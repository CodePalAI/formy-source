<?php

namespace App\Service\Mcp\Authoring;

use App\Models\Forms\Form;
use App\Service\AI\FormChat\FormSettingsCatalog;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use stdClass;

final readonly class AuthoringProjector
{
    private const FACTS = [
        'id' => 'identity', 'type' => 'type', 'name' => 'label', 'help' => 'help',
        'required' => 'required', 'hidden' => 'hidden', 'disabled' => 'disabled',
        'placeholder' => 'placeholder', 'width' => 'width', 'formula' => 'formula',
        'ai_locked' => 'authoring_locked', 'secret_input' => 'secret_input', 'file_upload' => 'file_upload',
    ];

    public function __construct(private DraftAuthoringDomain $domain, private DraftAuthoringArguments $inputs)
    {
    }

    public function preview(string $operation, AuthoringPlan $plan): stdClass
    {
        $before = $this->domain->data($plan->before);
        $after = $this->domain->data($plan->after);
        $changes = $operation === 'forms.settings.draft'
            ? $this->settings($plan, $before, $after)
            : $this->fields($operation, $plan, $before, $after);
        if ($this->canonical($before) !== $this->canonical($after)) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        if (($changes === []) !== ($plan->native['status'] === 'no_op')) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $fieldIds = array_values(array_unique(array_filter(array_column($changes, 'field_id'), fn ($id) => $id !== null)));
        $settings = array_values(array_filter(array_column($changes, 'setting'), fn ($key) => $key !== null));
        $delta = count($plan->after->properties) - count($plan->before->properties);

        return (object) [
            'kind' => 'form_authoring', 'version' => 1, 'operation_type' => $operation, 'operation_version' => 1,
            'target' => (object) [
                'workspace_id' => $plan->before->workspace_id, 'form_id' => $plan->before->id,
                'expected_revision' => $plan->before->definition_revision,
                'title' => $plan->before->title, 'visibility' => $plan->before->visibility,
            ],
            'affected_field_ids' => $fieldIds, 'referenced_field_ids' => $plan->references,
            'changes' => $changes,
            'counts' => (object) ['changes' => count($changes), 'affected_fields' => count($fieldIds), 'settings' => count($settings)],
            'consequences' => $this->consequences($changes),
            'cost' => (object) ['kind' => 'not_applicable'],
            'quota' => $delta === 0 ? [] : [(object) ['resource' => 'form_fields', 'delta' => $delta]],
            'effect' => 'not_executed',
        ];
    }

    public function fingerprint(Form $form): string
    {
        return hash('sha256', $this->canonical($this->domain->data($form)));
    }

    private function fields(string $operation, AuthoringPlan $plan, array &$before, array &$after): array
    {
        $old = array_column($before['properties'], null, 'id');
        $new = array_column($after['properties'], null, 'id');
        $touched = $this->inputs->touched($operation, $plan->arguments);
        $changes = [];
        foreach (array_unique([...array_keys($old), ...array_keys($new)]) as $id) {
            $oldField = $old[$id] ?? null;
            $newField = $new[$id] ?? null;
            if ($this->canonical($oldField) === $this->canonical($newField)) {
                continue;
            }
            if (! in_array((string) $id, $touched, true)) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
            $kind = match (true) {
                $oldField === null => 'field_added',
                $newField === null => 'field_removed',
                $operation === 'forms.calculations.draft' => 'calculation_changed',
                $operation === 'forms.logic.draft' => 'logic_changed',
                default => 'field_updated',
            };
            $facts = [];
            foreach (array_unique([...array_keys($oldField ?? []), ...array_keys($newField ?? [])]) as $key) {
                if (array_key_exists($key, $oldField ?? []) && array_key_exists($key, $newField ?? [])
                    && $this->canonical($oldField[$key]) === $this->canonical($newField[$key])) {
                    continue;
                }
                $left = $this->factValue($oldField, $key);
                $right = $this->factValue($newField, $key);
                if ($this->canonical($left) === $this->canonical($right)) {
                    if ($key === 'logic') {
                        throw new OperationException(OperationFailure::NotConfigured);
                    }
                    continue;
                }
                $name = self::FACTS[$key] ?? match ($key) {
                    'select' => 'options', 'logic' => 'logic',
                    default => throw new OperationException(OperationFailure::NotConfigured),
                };
                $facts[] = (object) ['name' => $name, 'before' => $left, 'after' => $right];
            }
            $changes[] = (object) ['kind' => $kind, 'field_id' => (string) $id, 'setting' => null, 'facts' => $facts];
        }
        $oldIds = array_map('strval', array_keys($old));
        $newIds = array_map('strval', array_keys($new));
        $retainedBefore = array_values(array_intersect($oldIds, $newIds));
        $retainedAfter = array_values(array_intersect($newIds, $oldIds));
        if ($retainedBefore !== $retainedAfter) {
            if ($operation !== 'forms.fields.draft') {
                throw new OperationException(OperationFailure::NotConfigured);
            }
            $moved = [];
            foreach ($plan->arguments->changes as $change) {
                if ($change->kind !== 'move' || ! isset($old[$change->field_id], $new[$change->field_id])) {
                    continue;
                }
                if (isset($moved[$change->field_id])) {
                    continue;
                }
                $moved[$change->field_id] = true;
                $left = array_search($change->field_id, $oldIds, true);
                $right = array_search($change->field_id, $newIds, true);
                $relativeLeft = array_search($change->field_id, $retainedBefore, true);
                $relativeRight = array_search($change->field_id, $retainedAfter, true);
                $facts = [];
                if ($left !== $right) {
                    $facts[] = (object) ['name' => 'position', 'before' => $this->scalar($left), 'after' => $this->scalar($right)];
                }
                if ($relativeLeft !== $relativeRight) {
                    $facts[] = (object) [
                        'name' => 'relative_position',
                        'before' => $this->scalar($relativeLeft), 'after' => $this->scalar($relativeRight),
                    ];
                }
                if ($facts !== []) {
                    $changes[] = (object) [
                        'kind' => 'field_moved', 'field_id' => $change->field_id, 'setting' => null,
                        'facts' => $facts,
                    ];
                }
            }
            if (! in_array('field_moved', array_column($changes, 'kind'), true)) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
        }
        foreach ($changes as $change) {
            if ($change->kind === 'field_added') {
                $change->facts[] = (object) [
                    'name' => 'position', 'before' => (object) ['kind' => 'absent'],
                    'after' => $this->scalar(array_search($change->field_id, $newIds, true)),
                ];
            }
        }
        $expectedArchive = $before['removed_properties'] ?? [];
        foreach ($old as $id => $field) {
            if (! isset($new[$id]) && ! str_starts_with($field['type'], 'nf-')
                && ! in_array((string) $id, array_column($expectedArchive, 'id'), true)) {
                $expectedArchive[] = $field;
            }
        }
        if ($this->canonical($expectedArchive) !== $this->canonical($after['removed_properties'] ?? [])) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        unset($before['properties'], $after['properties'], $before['removed_properties'], $after['removed_properties']);

        return $changes;
    }

    private function settings(AuthoringPlan $plan, array &$before, array &$after): array
    {
        $changes = [];
        foreach ($plan->arguments->changes as $change) {
            [$group, $key] = explode('.', $change->setting, 2);
            [$container, $target] = FormSettingsCatalog::target($key, FormSettingsCatalog::spec()[$group][$key]);
            $left = $container === null ? $this->factValue($before, $target) : $this->factValue($before[$container] ?? [], $target);
            $right = $container === null ? $this->factValue($after, $target) : $this->factValue($after[$container] ?? [], $target);
            if ($this->canonical($left) !== $this->canonical($right)) {
                $changes[] = (object) [
                    'kind' => 'setting_changed', 'field_id' => null, 'setting' => $change->setting,
                    'facts' => [(object) ['name' => 'value', 'before' => $left, 'after' => $right]],
                ];
            }
            if ($container === null) {
                unset($before[$target], $after[$target]);
            } else {
                unset($before[$container][$target], $after[$container][$target]);
            }
        }

        return $changes;
    }

    private function factValue(?array $field, string $key): stdClass
    {
        if ($field === null || ! array_key_exists($key, $field)) {
            return (object) ['kind' => 'absent'];
        }
        $value = $field[$key];
        if ($key === 'logic') {
            return AuthoringLogic::describe($value);
        }
        if ($key === 'select') {
            if (! is_array($value) || array_keys($value) !== ['options'] || ! is_array($value['options'])
                || ! array_is_list($value['options'])) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
            $options = [];
            foreach ($value['options'] as $option) {
                if (! is_array($option) || array_diff(array_keys($option), ['id', 'name']) !== []
                    || ! is_string($option['id'] ?? null) || ! is_string($option['name'] ?? null)) {
                    throw new OperationException(OperationFailure::NotConfigured);
                }
                $options[] = (object) ['id' => $option['id'], 'name' => $option['name']];
            }

            return (object) ['kind' => 'options', 'values' => $options];
        }

        return $this->scalar($value);
    }

    private function scalar(mixed $value): stdClass
    {
        return match (true) {
            $value === null => (object) ['kind' => 'null'],
            is_bool($value) => (object) ['kind' => 'boolean', 'value' => $value],
            is_int($value) => (object) ['kind' => 'integer', 'value' => $value],
            is_string($value) => (object) ['kind' => 'text', 'text' => $value],
            default => throw new OperationException(OperationFailure::NotConfigured),
        };
    }

    private function consequences(array $changes): array
    {
        if ($changes === []) {
            return ['no_change'];
        }
        $values = ['preserves_existing_submissions', 'changes_future_submission_behavior', 'standard_automated_safety_processing'];
        foreach ($changes as $change) {
            $values[] = match ($change->kind) {
                'field_removed' => 'removes_definition_fields',
                'calculation_changed' => 'changes_calculation_results',
                'logic_changed' => 'changes_visibility_rules',
                default => 'changes_form_presentation',
            };
            foreach ($change->facts as $fact) {
                if ($fact->name === 'required') {
                    $values[] = 'changes_required_answers';
                }
                if ($fact->name === 'hidden') {
                    $values[] = 'changes_visibility_rules';
                }
            }
            if ($change->kind === 'logic_changed') {
                $values[] = 'changes_required_answers';
                $values[] = 'changes_respondent_routing';
            }
        }

        return array_values(array_unique($values));
    }

    private function canonical(mixed $value): string
    {
        return json_encode(Form::canonicalDefinitionValue($value), JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
    }
}
