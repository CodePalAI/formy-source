<?php

namespace App\Service\Forms;

use App\Exceptions\FormRevisionException;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Rules\PropertyValidators\PaymentPropertyValidator;
use App\Service\AI\FormChat\FormSettingsCatalog;
use App\Service\AI\FormChat\FormChatValueCoercer;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use App\Service\AI\Prompts\Form\FormFieldSchemas;
use App\Service\Mcp\Contracts\OperationRegistry;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;
use Ramsey\Uuid\Uuid;

final class FormDraftChangeService
{
    public function __construct(private readonly FormDefinitionOperations $definitions)
    {
    }

    public function preview(User $actor, Form $form, int $expectedRevision, array $batch): array
    {
        return Workspace::withoutPersistentAttributeCache(fn () => User::withoutPersistentAttributeCache(
            fn () => $this->previewWithoutCacheWrites($actor, $form, $expectedRevision, $batch),
        ));
    }

    private function previewWithoutCacheWrites(User $actor, Form $form, int $expectedRevision, array $batch): array
    {
        return $this->definitions->locked($actor, $form, $expectedRevision, function (Form $locked) use ($actor, $batch) {
            $this->assertDraft($locked);
            [$data, $ids] = $this->compose($locked, $batch);
            $prepared = $this->definitions->prepare($actor, $locked, $data);
            $candidate = clone $locked;
            $candidate->fill($prepared['data']);

            return [
                'form' => $candidate,
                'status' => $candidate->definitionIsDirty() ? 'would_update' : 'no_op',
                'definition_revision' => $locked->definition_revision,
                'etag' => $locked->definitionEtag(),
                'warnings' => $prepared['warnings'],
                'cleanings' => $prepared['cleanings'],
                'generated_ids' => $ids,
            ];
        });
    }

    public function apply(User $actor, Form $form, int $expectedRevision, array $batch): array
    {
        return $this->definitions->locked($actor, $form, $expectedRevision, function (Form $locked) use ($actor, $batch) {
            $this->assertDraft($locked);
            [$data, $ids] = $this->compose($locked, $batch);
            $saved = $this->definitions->replace($actor, $locked, $locked->definition_revision, $data);

            return $saved + ['generated_ids' => $ids];
        });
    }

    private function assertDraft(Form $form): void
    {
        if ($form->trashed() || $form->visibility !== 'draft') {
            throw new FormRevisionException('form_live_changes_require_approval', 409, $form);
        }
    }

    private function compose(Form $form, array $batch): array
    {
        $this->keys($batch, ['operations', 'settings_operations', 'title'], 'batch');
        Validator::make($batch, [
            'operations' => ['sometimes', 'array', 'max:100'],
            'settings_operations' => ['sometimes', 'array', 'max:100'],
            'title' => ['sometimes', 'required', 'string', 'max:255'],
        ])->validate();
        $fingerprint = hash('sha256', json_encode(Form::canonicalDefinitionValue($batch), JSON_THROW_ON_ERROR));
        $seed = "formy:{$form->id}:{$form->definition_revision}:{$fingerprint}";
        $ids = [];
        $data = $this->definitions->editableData($form);
        $properties = $data['properties'];
        $reservedIds = [];
        $registry = OperationRegistry::application();
        $operations = $batch['operations'] ?? [];
        if (!array_is_list($operations) || !array_is_list($batch['settings_operations'] ?? [])) {
            $this->reject('batch');
        }
        foreach ($operations as $index => $operation) {
            if (!is_array($operation)) {
                $this->reject("operations.$index");
            }
            $allowed = match ($operation['action'] ?? null) {
                FormChatOperationSchemas::ACTION_ADD => ['client_id', 'block', 'before_id', 'after_id'],
                FormChatOperationSchemas::ACTION_UPDATE => ['id', 'block'],
                FormChatOperationSchemas::ACTION_DELETE, FormChatOperationSchemas::ACTION_CLEAR_LOGIC => ['id'],
                FormChatOperationSchemas::ACTION_MOVE => ['id', 'before_id', 'after_id'],
                'duplicate' => ['id', 'client_id', 'block', 'before_id', 'after_id'],
                default => $this->reject("operations.$index.action"),
            };
            $this->keys($operation, ['action', 'parent_id', ...$allowed], "operations.$index");
            if (array_key_exists('block', $operation) && (!is_array($operation['block']) || ($operation['block'] !== [] && array_is_list($operation['block'])))) {
                $this->reject("operations.$index.block");
            }
            if (isset($operation['client_id'])) {
                $ref = $operation['client_id'];
                if (!is_string($ref) || !preg_match('/^[A-Za-z][A-Za-z0-9_-]{0,63}$/D', $ref) || isset($ids[$ref])) {
                    $this->reject("operations.$index.client_id");
                }
                $id = $operation['block']['id'] ?? Uuid::uuid5(Uuid::NAMESPACE_URL, "$seed:$ref")->toString();
                $this->assertId($id, "operations.$index.block.id");
                $ids[$ref] = $id;
            }
        }
        foreach ($operations as $index => $operation) {
            $path = "operations.$index";
            $parent = isset($operation['parent_id']) ? $this->reference($operation['parent_id'], $ids, "$path.parent_id") : null;
            $groupIndex = $parent === null ? null : FormFieldOperations::indexOf($properties, $parent);
            if ($parent !== null && ($groupIndex === -1 || !RepeaterSchema::isRepeater($properties[$groupIndex]))) {
                $this->reject("$path.parent_id");
            }
            $fields = $parent === null ? $properties : RepeaterSchema::childFields($properties[$groupIndex]);
            $scope = $parent ?? '';
            if (!isset($reservedIds[$scope])) {
                $originalGroup = $parent === null ? -1 : FormFieldOperations::indexOf($form->properties, $parent);
                $originalFields = $parent === null ? $form->properties
                    : ($originalGroup === -1 ? $fields : RepeaterSchema::childFields($form->properties[$originalGroup]));
                $originalArchive = $originalGroup === -1 ? []
                    : RepeaterArchivist::archivedFields($form->properties[$originalGroup]);
                $archived = $parent === null ? $form->removed_properties
                    : RepeaterArchivist::archivedFields($properties[$groupIndex]);
                $reservedIds[$scope] = array_fill_keys(array_column([...$originalFields, ...$originalArchive, ...$archived, ...$fields], 'id'), true);
            }
            $operation = $this->mapReferences($operation, $ids, $path);
            $fields = $this->fieldChange($fields, $operation, $path, $seed, $ids, $registry, $reservedIds[$scope]);
            $reservedIds[$scope] += array_fill_keys(array_column($fields, 'id'), true);
            if ($parent === null) {
                $properties = $fields;
            } else {
                $properties[$groupIndex]['repeater']['fields'] = $fields;
            }
        }
        $data['properties'] = $properties;
        if (array_key_exists('title', $batch)) {
            $data['title'] = $batch['title'];
        }
        $allowed = $registry->get('forms.settings.draft')->variants;
        foreach ($batch['settings_operations'] ?? [] as $index => $operation) {
            $path = "settings_operations.$index";
            if (!is_array($operation) || !is_string($operation['action'] ?? null)) {
                $this->reject($path);
            }
            $action = $operation['action'];
            $spec = FormSettingsCatalog::spec()[$action] ?? [];
            $this->keys($operation, ['action', ...array_keys($spec)], $path);
            if ($spec === [] || !in_array($action, $allowed, true)) {
                $this->reject("$path.action");
            }
            foreach ($operation as $key => $value) {
                if ($key === 'action') {
                    continue;
                }
                if (!in_array("$action.$key", $allowed, true)) {
                    $this->reject("$path.$key");
                }
                if ($value === null) {
                    continue;
                }
                $resolved = FormChatValueCoercer::coerce($value, $spec[$key]);
                if ($resolved === false) {
                    $this->reject("$path.$key");
                }
                [$container, $target] = FormSettingsCatalog::target($key, $spec[$key]);
                if ($container === null) {
                    $data[$target] = $resolved[0];
                } else {
                    $data[$container] = array_replace((array) ($data[$container] ?? []), [$target => $resolved[0]]);
                }
            }
        }

        return [$data, $ids];
    }

    private function fieldChange(array $fields, array $operation, string $path, string $seed, array &$ids, OperationRegistry $registry, array $reservedIds): array
    {
        $action = $operation['action'] ?? null;
        $id = isset($operation['id']) ? $this->reference($operation['id'], $ids, "$path.id") : null;
        $index = $id === null ? -1 : FormFieldOperations::indexOf($fields, $id);
        $adds = in_array($action, [FormChatOperationSchemas::ACTION_ADD, 'duplicate'], true);
        if ($action !== FormChatOperationSchemas::ACTION_ADD && $index === -1) {
            $this->reject("$path.id");
        }
        if (array_key_exists('before_id', $operation) && array_key_exists('after_id', $operation)) {
            $this->reject($path);
        }
        $before = !array_key_exists('after_id', $operation);
        $anchor = $operation[$before ? 'before_id' : 'after_id'] ?? null;
        if ($anchor !== null) {
            $anchor = $this->reference($anchor, $ids, "$path.anchor");
        }
        if ($action === 'duplicate' && !array_key_exists('before_id', $operation) && !array_key_exists('after_id', $operation)) {
            $before = false;
            $anchor = $id;
        }
        if ($anchor !== null && FormFieldOperations::indexOf($fields, $anchor) === -1) {
            $this->reject("$path.anchor");
        }
        if ($adds || $action === FormChatOperationSchemas::ACTION_UPDATE) {
            if ($action !== 'duplicate' && !is_array($operation['block'] ?? null)) {
                $this->reject("$path.block");
            }
            $block = $action === FormChatOperationSchemas::ACTION_ADD ? $operation['block']
                : $this->merge($fields[$index], $operation['block'] ?? []);
            if ($adds) {
                $block['id'] = $operation['block']['id'] ?? $ids[$operation['client_id'] ?? ''] ?? null;
                $this->assertId($block['id'], "$path.block.id");
                if (isset($reservedIds[$block['id']])) {
                    $this->reject("$path.block.id");
                }
            } elseif (($block['id'] ?? null) !== $id) {
                $this->reject("$path.block.id");
            }
            $known = array_map(
                fn (array $entry) => FormFieldSchemas::typeForRef(basename($entry['$ref'])),
                FormFieldSchemas::propertyAnyOf(),
            );
            $known[] = PaymentPropertyValidator::TYPE;
            if (!in_array($block['type'] ?? null, $known, true)
                || !in_array($block['type'], $registry->get('forms.fields.draft')->variants, true)) {
                $this->reject("$path.block.type");
            }
            $block = $this->supplyNestedIds($block, "$path.block", $seed, $ids);
            if ($adds) {
                return FormFieldOperations::insert($fields, $block, $anchor, $before);
            }
            $fields[$index] = $block;
            return $fields;
        }
        if ($action === FormChatOperationSchemas::ACTION_DELETE) {
            array_splice($fields, $index, 1);
            return $fields;
        }
        if ($action === FormChatOperationSchemas::ACTION_CLEAR_LOGIC) {
            unset($fields[$index]['logic']);
            return $fields;
        }
        if ($action === FormChatOperationSchemas::ACTION_MOVE) {
            if (!array_key_exists('before_id', $operation) && !array_key_exists('after_id', $operation)) {
                $this->reject("$path.anchor");
            }
            return FormFieldOperations::move($fields, $id, $anchor, $before);
        }
        $this->reject("$path.action");
    }

    private function supplyNestedIds(array $block, string $path, string $seed, array &$ids): array
    {
        $type = $block['type'] ?? null;
        if (in_array($type, ['select', 'multi_select'], true) && is_array($block[$type]['options'] ?? null)) {
            foreach ($block[$type]['options'] as $index => $option) {
                if (is_array($option) && !isset($option['id'])) {
                    $key = "$path.$type.options.$index";
                    $block[$type]['options'][$index]['id'] = $ids[$key] = Uuid::uuid5(Uuid::NAMESPACE_URL, "$seed:$key")->toString();
                }
            }
        }
        if (RepeaterSchema::isRepeater($block) && is_array($block['repeater']['fields'] ?? null)) {
            foreach ($block['repeater']['fields'] as $index => $child) {
                if (!is_array($child)) {
                    continue;
                }
                $key = "$path.repeater.fields.$index";
                if (!isset($child['id'])) {
                    $child['id'] = $ids[$key] = Uuid::uuid5(Uuid::NAMESPACE_URL, "$seed:$key")->toString();
                }
                $block['repeater']['fields'][$index] = $this->supplyNestedIds($child, $key, $seed, $ids);
            }
        }

        return $block;
    }

    private function mapReferences(array $value, array $ids, string $path): array
    {
        foreach ($value as $key => $child) {
            if (is_array($child)) {
                $value[$key] = $this->mapReferences($child, $ids, "$path.$key");
            } elseif (is_string($child) && str_starts_with($child, '$') && in_array($key, ['id', 'parent_id', 'before_id', 'after_id', 'field_id', 'from_field', 'to_field', 'date_field', 'skipTo'], true)) {
                $value[$key] = $this->reference($child, $ids, "$path.$key");
            } elseif ($key === 'formula' && is_string($child)) {
                $value[$key] = preg_replace_callback('/\{\$([A-Za-z][A-Za-z0-9_-]*)\}/', fn ($match) => '{' . $this->reference('$' . $match[1], $ids, "$path.formula") . '}', $child);
            }
        }

        return $value;
    }

    private function reference(mixed $id, array $ids, string $path): string
    {
        if (is_string($id) && str_starts_with($id, '$')) {
            $id = $ids[substr($id, 1)] ?? null;
        }
        $this->assertId($id, $path);
        return $id;
    }

    private function merge(array $current, array $patch): array
    {
        foreach ($patch as $key => $value) {
            $current[$key] = is_array($value) && !array_is_list($value) && is_array($current[$key] ?? null)
                ? $this->merge($current[$key], $value)
                : $value;
        }
        return $current;
    }

    private function assertId(mixed $id, string $path): void
    {
        if (!is_string($id) || !preg_match('/^[A-Za-z0-9_-]{1,64}$/D', $id)) {
            $this->reject($path);
        }
    }

    private function keys(array $data, array $allowed, string $path): void
    {
        if (array_diff(array_keys($data), $allowed) !== []) {
            $this->reject($path);
        }
    }

    private function reject(string $path): never
    {
        throw ValidationException::withMessages([$path => trans('messages.form.form_changes_invalid')]);
    }
}
