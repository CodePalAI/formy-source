<?php

namespace App\Service\Mcp\Projections;

use App\Service\Forms\SubmissionRowExpander;
use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ViolationCode;
use InvalidArgumentException;

/**
 * Caller-derived bounds after live authorization. Never a replacement for it.
 */
final readonly class FieldSelection
{
    /** @var array<string, FieldDefinition> */
    private array $fields;

    /** @param list<FieldDefinition> $fields Complete explicit referenced IDs; no wildcard/null means all. */
    public function __construct(
        public int $workspaceId,
        public int $formId,
        public int $schemaRevision,
        array $fields,
        public bool $sensitiveReadAllowed = false,
        public bool $mayAddFields = false,
    ) {
        $validator = new SchemaValidator();
        foreach ([$workspaceId, $formId, $schemaRevision] as $id) {
            $validator->validate(Scalars::id(), $id);
        }
        if (! array_is_list($fields) || count($fields) > 500) {
            throw new InvalidArgumentException('Field selections must be bounded explicit lists.');
        }
        $map = [];
        foreach ($fields as $field) {
            if (! $field instanceof FieldDefinition || isset($map[$field->id])) {
                throw new InvalidArgumentException('Field selections require unique typed definitions.');
            }
            $map[$field->id] = $field;
        }
        ksort($map, SORT_STRING);
        $this->fields = $map;
    }

    /** @return list<string> */
    public function ids(): array
    {
        return array_map(fn (FieldDefinition $field): string => $field->id, array_values($this->fields));
    }

    public function contains(string $id): bool
    {
        return isset($this->fields[$id]);
    }

    public function field(string $id, ErrorCode $error = ErrorCode::InvalidInput, string $path = '$'): FieldDefinition
    {
        $field = $this->fields[$id] ?? null;
        if ($field === null || $field->secret || ($field->sensitive && ! $this->sensitiveReadAllowed)) {
            throw ContractViolation::at($error, $path, ViolationCode::Field);
        }
        $parts = SubmissionRowExpander::splitColumnId($id);
        if ($parts !== null) {
            $group = $this->field($parts[0], $error, $path);
            if ($group->type !== 'repeater') {
                throw ContractViolation::at($error, $path, ViolationCode::Field);
            }
        }

        return $field;
    }

    public function assertScope(int $workspaceId, int $formId, ErrorCode $error = ErrorCode::InvalidInput): void
    {
        if ($workspaceId !== $this->workspaceId || $formId !== $this->formId) {
            throw ContractViolation::at($error, '$', ViolationCode::Scope);
        }
    }

    public function assertCanAdd(ErrorCode $error = ErrorCode::InvalidInput): void
    {
        if (! $this->mayAddFields) {
            throw ContractViolation::at($error, '$.changes', ViolationCode::Field);
        }
    }

    public function fingerprint(): string
    {
        $fields = array_map(fn (FieldDefinition $field) => (object) get_object_vars($field), array_values($this->fields));
        $value = (object) [
            'workspace_id' => $this->workspaceId, 'form_id' => $this->formId, 'revision' => $this->schemaRevision,
            'fields' => $fields, 'sensitive_read' => $this->sensitiveReadAllowed, 'may_add_fields' => $this->mayAddFields,
        ];
        JsonValue::assertBudget($value, new ContractLimits(bytes: 262144), ErrorCode::InvalidInput);

        return hash('sha256', JsonValue::canonical($value));
    }
}
