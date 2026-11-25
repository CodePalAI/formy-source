<?php

namespace App\Service\Mcp\Submissions;

use App\Models\Forms\Form;
use App\Service\Forms\SubmissionRowExpander;
use App\Service\Forms\Submissions\SubmissionDefinitions;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Projections\StoredDefinitions;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\DataSchemas;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\FieldConstraints;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\ViolationCode;
use stdClass;

final readonly class SubmissionReadFields
{
    private array $inputTypes;

    public function __construct(private SafeContractValidator $contracts)
    {
        $catalog = json_decode(file_get_contents(resource_path('data/forms/blocks_types.json')), true, 32, JSON_THROW_ON_ERROR);
        $this->inputTypes = array_fill_keys([
            ...array_keys(array_filter($catalog, fn (array $block) => ($block['is_input'] ?? false) === true)),
            ...FieldConstraints::NUMERIC_TYPES,
        ], true);
    }

    public static function grant(string $operation): Grant
    {
        return match ($operation) {
            'submissions.query', 'submissions.detail' => Grant::SubmissionsRead,
            'submissions.analytics' => Grant::SubmissionsAggregate,
            default => throw new ContractViolation(ErrorCode::UnsupportedContract),
        };
    }

    /** @return list<string> Every value/query reference, including repeater parents. */
    public static function references(stdClass $arguments): array
    {
        $ids = [...($arguments->fields ?? []), ...($arguments->group_by ?? [])];
        foreach (['filters', 'order', 'metrics'] as $key) {
            foreach ($arguments->{$key} ?? [] as $reference) {
                if ($key === 'metrics' && $reference->kind === 'records') {
                    continue;
                }
                $ids[] = $reference->field_id;
            }
        }
        foreach ($ids as $id) {
            $parts = SubmissionRowExpander::splitColumnId($id);
            if ($parts !== null) {
                $ids[] = $parts[0];
            }
        }
        $ids = array_values(array_unique($ids));
        sort($ids, SORT_STRING);

        return $ids;
    }

    public function assertBounds(McpPolicyContext $context, string $operation, stdClass $arguments): array
    {
        $input = $this->contracts->inputShape($operation, $arguments);
        $references = self::references($input);
        $workspace = null;
        foreach ($context->grants()->selection()['workspaces'] as $candidate) {
            if ($candidate['workspace_id'] === $input->workspace_id) {
                $workspace = $candidate;
                break;
            }
        }
        if ($workspace === null || ($workspace['forms'] !== null
            && ! in_array($input->form_id, array_column($workspace['forms'], 'form_id'), true))) {
            throw new ContractViolation(ErrorCode::NotFound);
        }
        $grants = [self::grant($operation)];
        if (! ($operation === 'submissions.analytics' && DataSchemas::recordsOnly($input))) {
            $grants[] = Grant::SensitiveDataRead;
        }
        foreach ($grants as $grant) {
            if (! in_array($grant->value, $context->scopeCeiling(), true)
                || ! $context->grants()->allowsWorkspace($grant, $input->workspace_id, $input->form_id, $references)) {
                throw new ContractViolation(ErrorCode::Forbidden);
            }
        }

        return $references;
    }

    public function selection(McpPolicyContext $context, Form $form, string $operation, stdClass $arguments, SubmissionDefinitions $source): FieldSelection
    {
        $ids = $this->assertBounds($context, $operation, $arguments);
        $source->assertScope($form);
        if ((int) $form->id !== $arguments->form_id || (int) $form->workspace_id !== $arguments->workspace_id || $form->trashed()) {
            throw new ContractViolation(ErrorCode::NotFound);
        }
        $revision = $form->getAttribute('definition_revision');
        if (! is_int($revision) || $revision < 1) {
            throw new ContractViolation(ErrorCode::OperationUnavailable);
        }
        $definitions = $this->definitions($source);
        $selected = [];
        foreach ($ids as $id) {
            $definition = $definitions[$id] ?? null;
            if ($definition === null) {
                throw ContractViolation::at(ErrorCode::UnsupportedContract, '$.fields', ViolationCode::Field);
            }
            $selected[] = $definition;
        }
        $selection = new FieldSelection((int) $form->workspace_id, (int) $form->id, $revision, $selected, sensitiveReadAllowed: $ids !== []);
        $this->contracts->input($operation, $arguments, $selection);
        foreach ($arguments->fields ?? [] as $id) {
            $field = $selection->field($id);
            $kind = match (true) {
                $field->uploads => 'redacted',
                in_array($field->type, FieldConstraints::NUMERIC_TYPES, true) => 'decimal',
                in_array($field->type, ['checkbox', 'toggle_switch'], true) => 'boolean',
                $field->type === 'date' => 'date',
                $field->type === 'multi_select' => 'choices',
                $field->type === 'repeater' => 'repeater',
                default => 'text',
            };
            FieldConstraints::scalar($field, $kind, ErrorCode::UnsupportedContract, '$.fields');
        }

        return $selection;
    }

    /** Definitions are freshly loaded, never retained on the adapter registry. */
    public function definitions(SubmissionDefinitions $source): array
    {
        $current = StoredDefinitions::index($source->current);
        $history = StoredDefinitions::index($source->removed);
        if (array_intersect_key($current, $history) !== []) {
            throw ContractViolation::at(ErrorCode::UnsupportedContract, '$.fields', ViolationCode::Duplicate);
        }
        $result = [];
        foreach ($current + $history as $definition) {
            $field = $this->definition($definition);
            if ($field === null) {
                continue;
            }
            $result[$field->id] = $field;
            if ($field->type === 'repeater') {
                foreach (StoredDefinitions::repeater($definition, null)['fields'] as $child) {
                    $childField = $this->definition($child, $field->id);
                    if ($childField !== null) {
                        $result[$childField->id] = $childField;
                    }
                }
            }
        }

        return $result;
    }

    private function definition(array $definition, ?string $group = null): ?FieldDefinition
    {
        if (! isset($this->inputTypes[$definition['type'] ?? ''])) {
            return null;
        }
        foreach (['secret_input', 'file_upload'] as $flag) {
            if (array_key_exists($flag, $definition) && ! is_bool($definition[$flag])) {
                throw ContractViolation::at(ErrorCode::UnsupportedContract, '$.fields', ViolationCode::Type);
            }
        }
        $field = FieldDefinition::fromStored($definition, sensitive: true, groupId: $group);

        return $field->secret ? null : $field;
    }
}
