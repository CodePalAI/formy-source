<?php

namespace App\Service\Mcp\Projections;

use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\SubmissionRowExpander;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\FieldConstraints;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;
use Brick\Math\BigDecimal;
use Brick\Math\Exception\NumberFormatException;
use stdClass;

final class SubmissionProjector
{
    private readonly ResultEnvelope $results;

    public function __construct(OperationSchemaRegistry $registry)
    {
        $this->results = new ResultEnvelope($registry, new SafeContractValidator($registry));
    }

    /**
     * $row contains detached stored id/workspace_id/form_id/status/created_at/data/meta.
     * $artifactIds maps selected upload field IDs to already-authorized opaque UUIDs.
     * Never pass FormSubmissionResource: it queries relations and mints bearer URLs.
     *
     * @param list<string> $selectedFieldIds
     * @param array<string, list<string>> $artifactIds
     */
    public function submission(
        array $row,
        array $currentProperties,
        array $removedProperties,
        FieldSelection $selection,
        array $selectedFieldIds,
        array $artifactIds = [],
        bool $redactUnavailableArtifacts = false,
    ): stdClass {
        (new SchemaValidator())->validate(ValueSchema::list(Scalars::field(), 100, 1, true), $selectedFieldIds, ErrorCode::InvalidOutput);
        foreach (['id', 'workspace_id', 'form_id', 'status', 'created_at', 'data', 'meta'] as $key) {
            if (! array_key_exists($key, $row)) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Missing);
            }
        }
        if (! is_int($row['workspace_id']) || ! is_int($row['form_id']) || ! is_array($row['data']) || ! is_array($row['meta'])) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Type);
        }
        $selection->assertScope($row['workspace_id'], $row['form_id'], ErrorCode::InvalidOutput);
        $current = StoredDefinitions::index($currentProperties);
        $removed = StoredDefinitions::index($removedProperties);
        if (array_intersect_key($current, $removed) !== []) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Duplicate);
        }
        $groups = [];
        foreach ($selectedFieldIds as $id) {
            $selection->field($id, ErrorCode::InvalidOutput);
            $parts = SubmissionRowExpander::splitColumnId($id);
            $group = $parts === null ? $id : $parts[0];
            $groups[$group] ??= [];
            if ($parts !== null) {
                $groups[$group][] = $parts[1];
            }
        }
        $fields = [];
        $repeatedCells = 0;
        foreach ($groups as $id => $children) {
            $id = (string) $id;
            $definition = $current[$id] ?? $removed[$id] ?? null;
            if ($definition === null) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Unsupported);
            }
            $provenance = isset($current[$id]) ? 'current_definition' : 'archived_definition';
            $field = StoredDefinitions::assertMatches($definition, $selection);
            if ($field->type === 'repeater') {
                $fields[] = $this->repeater($definition, $row, $children, $selection, $repeatedCells, $redactUnavailableArtifacts);
            } else {
                if ($children !== []) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Unsupported);
                }
                $fields[] = $this->cell($definition, $row['data'], $selection, $provenance, $artifactIds, redactUnavailableArtifacts: $redactUnavailableArtifacts);
            }
        }
        $data = (object) [
            'workspace_id' => $row['workspace_id'], 'form_id' => $row['form_id'],
            'submission_id' => $row['id'], 'status' => $row['status'], 'created_at' => $row['created_at'],
            'selected_field_ids' => $selectedFieldIds, 'fields' => $fields,
        ];

        return $this->results->make('submissions.detail', 'read', $data, $selection)->data;
    }

    private function repeater(array $definition, array $row, array $children, FieldSelection $selection, int &$repeatedCells, bool $redactUnavailableArtifacts): stdClass
    {
        $id = $definition['id'];
        $group = StoredDefinitions::repeater($definition, $row['meta']);
        $childDefinitions = $childProvenance = [];
        $fallback = null;
        foreach ($children as $child) {
            $childDefinition = $group['fields'][$child] ?? null;
            $provenance = $group['provenance'];
            if ($childDefinition === null) {
                $entries = $row['data'][$id] ?? [];
                if (! is_array($entries)) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Unsupported);
                }
                foreach ($entries as $entry) {
                    if (! is_array($entry) || array_key_exists($child, $entry)) {
                        throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Unsupported);
                    }
                }
                $fallback ??= StoredDefinitions::repeater($definition, null);
                $childDefinition = $fallback['fields'][$child] ?? null;
                if ($childDefinition === null) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Unsupported);
                }
                $provenance = 'current_fallback';
            }
            StoredDefinitions::assertMatches($childDefinition, $selection, $id);
            $childDefinitions[$child] = $childDefinition;
            $childProvenance[$child] = $provenance;
        }
        $value = (object) ['kind' => 'missing'];
        if (array_key_exists($id, $row['data'])) {
            $entries = $row['data'][$id];
            if ($entries === null) {
                $value->kind = 'null';
            } else {
                if (! is_array($entries) || ! array_is_list($entries) || count($entries) > RepeaterSchema::ENTRIES_CEILING) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Limit);
                }
                $repeatedCells += count($entries) * count($children);
                if ($repeatedCells > RepeaterSchema::MAX_CELLS_PER_SUBMISSION) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Limit);
                }
                $value = (object) ['kind' => 'repeater', 'rows' => []];
                foreach ($entries as $index => $entry) {
                    if (! is_array($entry) || ($entry !== [] && array_is_list($entry))) {
                        throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Type);
                    }
                    $cells = [];
                    foreach ($children as $childId) {
                        $cells[] = $this->cell($childDefinitions[$childId], $entry, $selection, $childProvenance[$childId], [], $id, $redactUnavailableArtifacts);
                    }
                    $value->rows[] = (object) ['index' => $index, 'fields' => $cells];
                }
            }
        }

        return (object) [
            'field_id' => $id, 'name' => $group['name'], 'field_type' => 'repeater',
            'provenance' => $group['provenance'], 'value' => $value,
        ];
    }

    private function cell(array $definition, array $data, FieldSelection $selection, string $provenance, array $artifactIds, ?string $groupId = null, bool $redactUnavailableArtifacts = false): stdClass
    {
        $field = StoredDefinitions::assertMatches($definition, $selection, $groupId);
        $id = $definition['id'];
        $value = (object) ['kind' => 'missing'];
        if (array_key_exists($id, $data)) {
            $value = $this->value($field, $data[$id], $artifactIds, $redactUnavailableArtifacts);
        }

        return (object) [
            'field_id' => $field->id, 'name' => $definition['name'] ?? null,
            'field_type' => $field->type, 'provenance' => $provenance, 'value' => $value,
        ];
    }

    private function value(FieldDefinition $field, mixed $raw, array $artifactIds, bool $redactUnavailableArtifacts): stdClass
    {
        if ($raw === null) {
            return (object) ['kind' => 'null'];
        }
        if ($field->uploads) {
            if (! array_key_exists($field->id, $artifactIds)) {
                if ($redactUnavailableArtifacts) {
                    return (object) ['kind' => 'redacted', 'reason' => 'artifact_reference_unavailable'];
                }
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Unsupported);
            }

            return (object) ['kind' => 'artifacts', 'artifact_ids' => $artifactIds[$field->id]];
        }
        if (in_array($field->type, FieldConstraints::NUMERIC_TYPES, true)) {
            if ((! is_int($raw) && ! is_float($raw) && ! is_string($raw)) || (is_float($raw) && ! is_finite($raw))) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Type);
            }
            if (is_string($raw)) {
                (new SchemaValidator())->validate(Scalars::decimal(), $raw, ErrorCode::InvalidOutput);
            } elseif (abs($raw) >= 1.0e18) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Constraint);
            }
            try {
                $decimal = (string) BigDecimal::of($raw)->strippedOfTrailingZeros();
            } catch (NumberFormatException) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Type);
            }

            return (object) ['kind' => 'decimal', 'value' => $decimal];
        }
        $kind = match ($field->type) {
            'checkbox', 'toggle_switch' => 'boolean',
            'multi_select' => 'choices',
            'date' => is_string($raw) && strlen($raw) === 20 ? 'timestamp' : 'date',
            default => 'text',
        };
        FieldConstraints::scalar($field, $kind, ErrorCode::InvalidOutput, '$.fields');

        return (object) ['kind' => $kind, 'value' => $raw];
    }
}
