<?php

namespace App\Service\Mcp\Schemas;

use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Forms\RepeaterSchema;
use App\Service\Mcp\Projections\FieldDefinition;
use stdClass;

final class DataSchemas
{
    public static function filters(): ValueSchema
    {
        $cases = [];
        foreach (['eq', 'neq', 'lt', 'lte', 'gt', 'gte'] as $operator) {
            $cases[$operator] = ValueSchema::object([
                'operator' => ValueSchema::enum([$operator]), 'field_id' => Scalars::field(),
                'value' => ScalarValue::schema(textLimit: 256, includeMissing: false),
            ]);
        }
        foreach (['is_null', 'is_missing'] as $operator) {
            $cases[$operator] = ValueSchema::object([
                'operator' => ValueSchema::enum([$operator]), 'field_id' => Scalars::field(),
            ]);
        }

        return ValueSchema::list(ValueSchema::variant('operator', $cases), 10);
    }

    public static function queryBase(): array
    {
        return CoreSchemas::target() + [
            'status' => ValueSchema::enum(['completed', 'partial']),
            'filters' => self::filters(),
        ];
    }

    public static function query(): ValueSchema
    {
        $properties = self::queryBase() + CoreSchemas::pagination() + [
            'fields' => ValueSchema::list(Scalars::field(), 100, 1, true),
            'order' => ValueSchema::list(ValueSchema::object([
                'field_id' => Scalars::field(), 'direction' => ValueSchema::enum(['asc', 'desc']),
            ]), 3),
        ];

        return ValueSchema::object($properties + ['created_at' => CreatedAtWindow::schema()], array_keys($properties));
    }

    public static function detail(): ValueSchema
    {
        return ValueSchema::object(CoreSchemas::target() + [
            'submission_id' => Scalars::id(), 'fields' => ValueSchema::list(Scalars::field(), 100, 1, true),
        ]);
    }

    public static function summaryQuery(): ValueSchema
    {
        $properties = self::queryBase() + [
            'group_by' => ValueSchema::list(Scalars::field(), 3, unique: true),
            'metrics' => ValueSchema::list(self::metric(), 20, 1, true),
            'limit' => ValueSchema::integer(1, 50),
        ];

        return ValueSchema::object($properties + ['created_at' => CreatedAtWindow::schema()], array_keys($properties));
    }

    public static function recordsOnly(stdClass $arguments): bool
    {
        return isset($arguments->metrics, $arguments->filters, $arguments->group_by)
            && count($arguments->metrics) === 1 && $arguments->metrics[0]->kind === 'records'
            && $arguments->filters === [] && $arguments->group_by === [];
    }

    private static function metric(bool $output = false): ValueSchema
    {
        $cases = [];
        foreach (['count', 'missing', 'null', 'sum', 'min', 'max', 'records'] as $kind) {
            $properties = ['kind' => ValueSchema::enum([$kind])];
            if ($kind !== 'records') {
                $properties['field_id'] = Scalars::field();
            }
            if ($output) {
                $value = Scalars::decimal(integerDigits: 22);
                $properties += ['value' => $kind === 'records' ? $value : $value->nullable(), 'denominator' => ValueSchema::integer()];
            }
            $cases[$kind] = ValueSchema::object($properties);
        }

        return ValueSchema::variant('kind', $cases);
    }

    public static function cell(bool $includeRepeater = true): ValueSchema
    {
        $values = ScalarValue::schema()->cases;
        $values['choices'] = ValueSchema::object([
            'kind' => ValueSchema::enum(['choices']), 'value' => ValueSchema::list(ValueSchema::text(500), 100),
        ]);
        $values['artifacts'] = ValueSchema::object([
            'kind' => ValueSchema::enum(['artifacts']), 'artifact_ids' => ValueSchema::list(Scalars::uuid(), 20, unique: true),
        ]);
        $values['redacted'] = ValueSchema::object([
            'kind' => ValueSchema::enum(['redacted']),
            'reason' => ValueSchema::enum(['artifact_reference_unavailable']),
        ]);
        if ($includeRepeater) {
            $values['repeater'] = ValueSchema::object([
                'kind' => ValueSchema::enum(['repeater']),
                'rows' => ValueSchema::list(ValueSchema::object([
                    'index' => ValueSchema::integer(0, RepeaterSchema::ENTRIES_CEILING - 1),
                    'fields' => ValueSchema::list(self::cell(false), 70),
                ]), RepeaterSchema::ENTRIES_CEILING),
            ]);
        }

        return ValueSchema::object([
            'field_id' => Scalars::field(), 'name' => ValueSchema::text(500),
            'field_type' => ValueSchema::enum(FieldDefinition::types()),
            'provenance' => ValueSchema::enum(['current_definition', 'archived_definition', 'submission_snapshot', 'current_fallback']),
            'value' => ValueSchema::variant('kind', $values),
        ]);
    }

    public static function submission(): ValueSchema
    {
        return ValueSchema::object(CoreSchemas::target() + [
            'submission_id' => Scalars::id(), 'status' => ValueSchema::enum(['completed', 'partial']),
            'created_at' => Scalars::timestamp(),
            'selected_field_ids' => ValueSchema::list(Scalars::field(), 100, 1, true),
            'fields' => ValueSchema::list(self::cell(), 100),
        ]);
    }

    public static function summary(): ValueSchema
    {
        return ValueSchema::object(CoreSchemas::target() + [
            'status' => ValueSchema::enum(['completed', 'partial']),
            'source' => ValueSchema::enum(['actual_submissions']),
            'timezone' => ValueSchema::enum(['UTC']),
            'groups' => ValueSchema::list(ValueSchema::object([
                'keys' => ValueSchema::list(ValueSchema::object([
                    'field_id' => Scalars::field(), 'value' => ScalarValue::schema(),
                ]), 3),
                'metrics' => ValueSchema::list(self::metric(output: true), 20, 1),
            ]), 50),
            'truncated' => ValueSchema::boolean(),
        ]);
    }

    public static function export(): ValueSchema
    {
        return ExportSchemas::input();
    }
}
