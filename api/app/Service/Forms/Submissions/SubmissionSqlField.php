<?php

namespace App\Service\Forms\Submissions;

use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\FieldConstraints;
use App\Service\Mcp\Schemas\ViolationCode;
use InvalidArgumentException;
use stdClass;

final readonly class SubmissionSqlField
{
    private const DECIMAL = '^-?(0|[1-9][0-9]{0,17})([.][0-9]{1,100})?$';

    private const DATE = '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';

    private const TIMESTAMP = '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]([.]0{1,6})?(Z|[+-](0[0-9]|1[0-3]):[0-5][0-9]|[+-]14:00)$';

    public string $alias;

    public function __construct(public FieldDefinition $field, int $index)
    {
        if ($index < 0 || $index > 499 || str_contains($field->id, '::')) {
            throw new InvalidArgumentException('SQL field references require a bounded top-level descriptor.');
        }
        $this->alias = 'f'.$index;
    }

    /** JSON keys are parameters, never identifier or JSONPath interpolation. */
    public function select(): array
    {
        return [
            "jsonb_exists(data, ?) AS {$this->alias}_present, jsonb_typeof(jsonb_extract_path(data, ?)) AS {$this->alias}_kind, jsonb_extract_path_text(data, ?) AS {$this->alias}_text",
            [$this->field->id, $this->field->id, $this->field->id],
        ];
    }

    public function present(): string
    {
        return $this->alias.'_present';
    }

    public function kind(): string
    {
        return $this->alias.'_kind';
    }

    public function text(): string
    {
        return $this->alias.'_text';
    }

    public function rank(): string
    {
        return "CASE WHEN NOT {$this->present()} THEN 0 WHEN {$this->kind()} = 'null' THEN 1 ELSE 2 END";
    }

    public function comparable(): bool
    {
        try {
            FieldConstraints::comparable($this->field, ErrorCode::UnsupportedContract, '$.fields');
        } catch (ContractViolation) {
            return false;
        }

        return true;
    }

    public function validValue(): string
    {
        $kind = $this->kind();
        $text = $this->text();
        if (in_array($this->field->type, FieldConstraints::NUMERIC_TYPES, true)) {
            $numeric = $this->numeric();

            return "({$kind} IN ('number', 'string') AND {$text} ~ '".self::DECIMAL."' AND {$text} !~ E'[\\r\\n]' AND scale({$numeric}) <= 6)";
        }
        if (in_array($this->field->type, ['checkbox', 'toggle_switch'], true)) {
            return "{$kind} = 'boolean'";
        }
        if ($this->field->type === 'date') {
            $value = $this->dateTime();

            return "({$value} >= TIMESTAMPTZ '0001-01-01 00:00:00+00' AND {$value} <= TIMESTAMPTZ '9999-12-31 23:59:59+00')";
        }

        return "({$kind} = 'string' AND char_length({$text}) <= 4096)";
    }

    public function value(): string
    {
        if (in_array($this->field->type, FieldConstraints::NUMERIC_TYPES, true)) {
            return $this->numeric();
        }
        if (in_array($this->field->type, ['checkbox', 'toggle_switch'], true)) {
            return "CASE WHEN {$this->kind()} = 'boolean' THEN {$this->text()}::boolean END";
        }
        if ($this->field->type === 'date') {
            return $this->dateTime();
        }

        return "CASE WHEN {$this->kind()} = 'string' THEN {$this->text()} COLLATE \"C\" END";
    }

    public function parameter(stdClass $scalar): array
    {
        return match ($scalar->kind) {
            'decimal' => ['?::numeric', [$scalar->value]],
            'boolean' => ['?::boolean', [$scalar->value ? 'true' : 'false']],
            'date' => ['?::timestamptz', [$scalar->value.'T00:00:00Z']],
            'timestamp' => ['?::timestamptz', [$scalar->value]],
            'text' => ['?::text COLLATE "C"', [$scalar->value]],
            default => throw ContractViolation::at(ErrorCode::InvalidInput, '$.filters', ViolationCode::Unsupported),
        };
    }

    public function groupKind(): string
    {
        $actual = match (true) {
            in_array($this->field->type, FieldConstraints::NUMERIC_TYPES, true) => "'decimal'",
            in_array($this->field->type, ['checkbox', 'toggle_switch'], true) => "'boolean'",
            $this->field->type === 'date' => "CASE WHEN length({$this->text()}) = 10 THEN 'date' ELSE 'timestamp' END",
            default => "'text'",
        };

        return "CASE WHEN NOT {$this->present()} THEN 'missing' WHEN {$this->kind()} = 'null' THEN 'null' ELSE {$actual} END";
    }

    public function scalarText(): string
    {
        $value = $this->field->type === 'date'
            ? "CASE WHEN length({$this->text()}) = 10 THEN {$this->text()} ELSE to_char({$this->value()} AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') END"
            : "({$this->value()})::text";

        return "CASE WHEN {$this->rank()} = 2 THEN {$value} END";
    }

    private function numeric(): string
    {
        return "CASE WHEN {$this->kind()} IN ('number', 'string') AND {$this->text()} ~ '".self::DECIMAL."' AND {$this->text()} !~ E'[\\r\\n]' THEN trim_scale({$this->text()}::numeric) END";
    }

    private function dateTime(): string
    {
        $text = $this->text();
        $valid = "{$this->kind()} = 'string' AND left({$text}, 4) <> '0000' AND right({$text}, 6) <> '-00:00' AND {$text} !~ E'[\\r\\n]'
            AND (({$text} ~ '".self::DATE."' AND pg_input_is_valid({$text}, 'date'))
                OR ({$text} ~ '".self::TIMESTAMP."' AND pg_input_is_valid({$text}, 'timestamp with time zone')))";

        return "CASE WHEN {$valid} THEN CASE WHEN length({$text}) = 10 THEN ({$text} || 'T00:00:00Z')::timestamptz ELSE {$text}::timestamptz END END";
    }
}
