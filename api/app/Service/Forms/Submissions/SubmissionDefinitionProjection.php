<?php

namespace App\Service\Forms\Submissions;

use App\Service\Forms\RepeaterArchivist;
use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\SubmissionRowExpander;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use InvalidArgumentException;

final class SubmissionDefinitionProjection
{
    private const KEYS = "'id', 'name', 'type', 'secret_input', 'file_upload'";

    /** @return array{string,list<string>} */
    public static function properties(string $column, array $references): array
    {
        if (! in_array($column, ['properties', 'removed_properties'], true)) {
            throw new InvalidArgumentException('Only declared definition sources may be projected.');
        }
        (new SchemaValidator())->validate(ValueSchema::list(Scalars::field(), 256, 1, true), $references);
        $roots = $children = [];
        foreach ($references as $reference) {
            $parts = SubmissionRowExpander::splitColumnId($reference);
            $roots[] = $parts === null ? $reference : $parts[0];
            if ($parts !== null) {
                $children[] = $reference;
            }
        }
        $roots = array_values(array_unique($roots));
        $rootParameters = implode(', ', array_fill(0, count($roots), '?'));
        $childParameters = implode(', ', array_fill(0, count($children), '?'));
        $childPredicate = $children === [] ? 'false' : "(definition.value->>'id') || '::' || (child.value->>'id') IN ({$childParameters})";
        $metadata = self::metadata('definition.value');
        $childMetadata = self::metadata('child.value');
        $currentLimit = RepeaterSchema::MAX_CHILD_FIELDS;
        $removedLimit = RepeaterArchivist::MAX_ARCHIVED_FIELDS;
        $currentChildren = "(SELECT COALESCE(jsonb_agg({$childMetadata} ORDER BY child.ordinality), '[]'::jsonb)
            FROM jsonb_array_elements(definition.value->'repeater'->'fields') WITH ORDINALITY AS child(value, ordinality)
            WHERE {$childPredicate})";
        $removedChildren = "(SELECT COALESCE(jsonb_agg({$childMetadata} ORDER BY child.ordinality), '[]'::jsonb)
            FROM jsonb_array_elements(COALESCE(definition.value->'repeater'->'removed_fields', '[]'::jsonb)) WITH ORDINALITY AS child(value, ordinality)
            WHERE {$childPredicate})";
        $validRepeater = "jsonb_typeof(definition.value->'repeater') = 'object'
            AND jsonb_typeof(definition.value->'repeater'->'fields') = 'array'
            AND jsonb_typeof(COALESCE(definition.value->'repeater'->'removed_fields', '[]'::jsonb)) = 'array'";
        $repeater = "CASE WHEN {$validRepeater} THEN
            CASE WHEN jsonb_array_length(definition.value->'repeater'->'fields') <= {$currentLimit}
                AND jsonb_array_length(COALESCE(definition.value->'repeater'->'removed_fields', '[]'::jsonb)) <= {$removedLimit}
                THEN jsonb_build_object('fields', {$currentChildren}, 'removed_fields', {$removedChildren})
                ELSE 'null'::jsonb END ELSE 'null'::jsonb END";
        $projected = "{$metadata} || CASE WHEN definition.value->>'type' = 'repeater'
            THEN jsonb_build_object('repeater', {$repeater}) ELSE '{}'::jsonb END";
        $sql = "(SELECT COALESCE(jsonb_agg({$projected} ORDER BY definition.ordinality), '[]'::jsonb)
            FROM jsonb_array_elements(COALESCE({$column}::jsonb, '[]'::jsonb)) WITH ORDINALITY AS definition(value, ordinality)
            WHERE definition.value->>'id' IN ({$rootParameters}))";

        return [$sql, [...$children, ...$children, ...$roots]];
    }

    /** @return array{string,list<string>} */
    public static function snapshot(FieldSelection $selection, array $selectedIds): array
    {
        $groups = $children = [];
        foreach ($selectedIds as $id) {
            $field = $selection->field($id);
            $parts = SubmissionRowExpander::splitColumnId($id);
            if ($parts !== null) {
                $groups[] = $parts[0];
                $children[] = $id;
            } elseif ($field->type === 'repeater') {
                $groups[] = $id;
            }
        }
        if ($groups === []) {
            return ["'{}'::jsonb", []];
        }
        $groups = array_values(array_unique($groups));
        $groupParameters = implode(', ', array_fill(0, count($groups), '?'));
        $childParameters = implode(', ', array_fill(0, count($children), '?'));
        $childPredicate = $children === [] ? 'false' : "snapshot_group.key || '::' || (child.value->>'id') IN ({$childParameters})";
        $metadata = self::metadata('child.value');
        $maximum = RepeaterSchema::MAX_CHILD_FIELDS + RepeaterArchivist::MAX_ARCHIVED_FIELDS;
        $fields = "(SELECT COALESCE(jsonb_agg({$metadata} ORDER BY child.ordinality), '[]'::jsonb)
            FROM jsonb_array_elements(snapshot_group.value->'fields') WITH ORDINALITY AS child(value, ordinality)
            WHERE {$childPredicate})";
        $group = "CASE WHEN jsonb_typeof(snapshot_group.value->'fields') = 'array' THEN
            CASE WHEN jsonb_array_length(snapshot_group.value->'fields') <= {$maximum}
                THEN jsonb_build_object('name', CASE WHEN jsonb_typeof(snapshot_group.value->'name') = 'string' THEN snapshot_group.value->'name' ELSE 'null'::jsonb END, 'fields', {$fields})
                ELSE jsonb_build_object('fields', NULL) END ELSE jsonb_build_object('fields', NULL) END";
        $source = "meta->'repeaters'->'groups'";
        $selected = "(SELECT COALESCE(jsonb_object_agg(snapshot_group.key, {$group}), '{}'::jsonb)
            FROM jsonb_each(CASE WHEN jsonb_typeof({$source}) = 'object' THEN {$source} ELSE '{}'::jsonb END) AS snapshot_group
            WHERE snapshot_group.key IN ({$groupParameters}))";
        $sql = "CASE WHEN NOT COALESCE(jsonb_exists(meta, 'repeaters'), false) THEN '{}'::jsonb
            WHEN meta->'repeaters'->'version' = '1'::jsonb AND (jsonb_typeof({$source}) = 'object' OR {$source} = '[]'::jsonb)
                THEN jsonb_build_object('repeaters', jsonb_build_object('version', 1, 'groups', {$selected}))
            ELSE jsonb_build_object('repeaters', NULL) END";

        return [$sql, [...$children, ...$groups]];
    }

    private static function metadata(string $source): string
    {
        $keys = self::KEYS;

        return "(SELECT COALESCE(jsonb_object_agg(property.key,
            CASE WHEN jsonb_typeof(property.value) = CASE WHEN property.key IN ('secret_input', 'file_upload') THEN 'boolean' ELSE 'string' END
                THEN property.value ELSE 'null'::jsonb END), '{}'::jsonb)
            FROM jsonb_each(CASE WHEN jsonb_typeof({$source}) = 'object' THEN {$source} ELSE '{}'::jsonb END) AS property
            WHERE property.key IN ({$keys}))";
    }
}
