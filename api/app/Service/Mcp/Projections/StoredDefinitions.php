<?php

namespace App\Service\Mcp\Projections;

use App\Service\Forms\RepeaterArchivist;
use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\RepeaterSnapshot;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;

final class StoredDefinitions
{
    /** @return array<string, array> */
    public static function index(array $definitions): array
    {
        if (! array_is_list($definitions) || count($definitions) > 1000) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Limit);
        }
        $result = [];
        foreach ($definitions as $definition) {
            if (! is_array($definition) || ! isset($definition['id']) || ! is_string($definition['id'])
                || isset($result[$definition['id']])) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Type);
            }
            (new SchemaValidator())->validate(Scalars::reference(), $definition['id'], ErrorCode::InvalidOutput);
            $result[$definition['id']] = $definition;
        }

        return $result;
    }

    public static function assertMatches(array $definition, FieldSelection $selection, ?string $group = null): FieldDefinition
    {
        $actual = FieldDefinition::fromStored($definition, groupId: $group);
        $selected = $selection->field($actual->id, ErrorCode::InvalidOutput);
        if ($actual->secret || $actual->type !== $selected->type || $actual->uploads !== $selected->uploads) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Field);
        }

        return $selected;
    }

    /** @return array{fields: array<string,array>, provenance: string, name: mixed} */
    public static function repeater(array $definition, ?array $meta): array
    {
        $id = $definition['id'];
        if ($meta !== null && array_key_exists(RepeaterSnapshot::META_KEY, $meta)) {
            $snapshot = $meta[RepeaterSnapshot::META_KEY];
            if (! is_array($snapshot) || ($snapshot['version'] ?? null) !== RepeaterSnapshot::VERSION
                || ! is_array($snapshot['groups'] ?? null)) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Unsupported);
            }
            if (array_key_exists($id, $snapshot['groups'])) {
                $group = RepeaterSnapshot::groupIn($meta, $id);
                if ($group === null || ! is_array($group['fields'] ?? null) || ! array_is_list($group['fields']) || count($group['fields']) > 70) {
                    throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Type);
                }
                $fields = self::index($group['fields']);
                foreach ($fields as $field) {
                    (new SchemaValidator())->validate(ValueSchema::text(500), $field['name'] ?? null, ErrorCode::InvalidOutput);
                }

                return ['fields' => $fields, 'provenance' => 'submission_snapshot', 'name' => $group['name'] ?? null];
            }
        }
        if (! isset($definition['repeater']) || ! is_array($definition['repeater'])
            || ! isset($definition['repeater']['fields']) || ! is_array($definition['repeater']['fields'])) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Type);
        }
        foreach (['fields' => RepeaterSchema::MAX_CHILD_FIELDS, RepeaterArchivist::ARCHIVE_KEY => RepeaterArchivist::MAX_ARCHIVED_FIELDS] as $key => $limit) {
            $source = $definition['repeater'][$key] ?? [];
            if (! is_array($source) || count($source) > $limit) {
                throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Limit);
            }
            self::index($source);
        }
        $fields = RepeaterArchivist::allFields($definition);
        if (count($fields) > 70) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.fields', ViolationCode::Limit);
        }

        return [
            'fields' => self::index($fields),
            'provenance' => $meta === null ? 'current_definition' : 'current_fallback',
            'name' => $definition['name'] ?? null,
        ];
    }
}
