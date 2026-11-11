<?php

namespace App\Service\Forms\Submissions;

use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\SubmissionRowExpander;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\ViolationCode;
use stdClass;

final class SubmissionSqlProjection
{
    /** @param list<string> $selectedIds */
    public static function select(FieldSelection $selection, array $selectedIds): array
    {
        $groups = [];
        foreach ($selectedIds as $id) {
            $selection->field($id);
            $parts = SubmissionRowExpander::splitColumnId($id);
            $groups[$parts[0] ?? $id] ??= [];
            if ($parts !== null) {
                $groups[$parts[0]][] = $parts[1];
            }
        }
        $pairs = [];
        foreach ($groups as $id => $children) {
            $id = (string) $id;
            if ($selection->field($id)->type === 'repeater') {
                $atom = ["jsonb_build_object('present', jsonb_exists(data, ?), 'kind', jsonb_typeof(jsonb_extract_path(data, ?)))", [$id, $id]];
                $pairs[] = [$id, self::repeater($selection, $id, $children, $atom)];
            } else {
                $pairs[] = [$id, self::atom('data', $id, $selection->field($id)->uploads)];
            }
        }

        return self::object($pairs);
    }

    /** SQL atoms carry numeric lexemes as text, never PHP binary floating point. */
    private static function atom(string $source, string $id, bool $presenceOnly = false): array
    {
        $text = $presenceOnly ? "''" : "jsonb_extract_path_text({$source}, ?)";

        return [
            "jsonb_build_object('present', jsonb_exists({$source}, ?), 'kind', jsonb_typeof(jsonb_extract_path({$source}, ?)), 'text', {$text})",
            $presenceOnly ? [$id, $id] : [$id, $id, $id],
        ];
    }

    private static function repeater(FieldSelection $selection, string $id, array $children, array $atom): array
    {
        $fields = self::object(array_map(fn (string $child) => [
            $child, self::atom('entry', $child, $selection->field(SubmissionRowExpander::columnId($id, $child))->uploads),
        ], $children));
        $sql = $atom[0]." || jsonb_build_object('entries', CASE WHEN jsonb_typeof(jsonb_extract_path(data, ?)) = 'array' THEN jsonb_array_length(jsonb_extract_path(data, ?)) ELSE NULL END, 'rows', (SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', jsonb_typeof(entry), 'empty', entry = '[]'::jsonb, 'fields', {$fields[0]}) ORDER BY ordinal), '[]'::jsonb) FROM (SELECT entry, ordinal FROM jsonb_array_elements(CASE WHEN jsonb_typeof(jsonb_extract_path(data, ?)) = 'array' THEN jsonb_extract_path(data, ?) ELSE '[]'::jsonb END) WITH ORDINALITY AS elements(entry, ordinal) LIMIT ".(RepeaterSchema::ENTRIES_CEILING + 1).') AS bounded_entries))';

        return [$sql, [...$atom[1], $id, $id, ...$fields[1], $id, $id]];
    }

    /** Chunk below PostgreSQL's function-argument ceiling without losing fields. */
    private static function object(array $pairs): array
    {
        if ($pairs === []) {
            return ["'{}'::jsonb", []];
        }
        $chunks = $bindings = [];
        foreach (array_chunk($pairs, 32) as $chunk) {
            $sql = [];
            foreach ($chunk as [$key, [$value, $parameters]]) {
                $sql[] = '?::text, '.$value;
                array_push($bindings, $key, ...$parameters);
            }
            $chunks[] = 'jsonb_build_object('.implode(', ', $sql).')';
        }

        return ['('.implode(' || ', $chunks).')', $bindings];
    }

    public static function decode(stdClass $atoms, FieldSelection $selection): array
    {
        $data = [];
        $cells = 0;
        foreach (get_object_vars($atoms) as $id => $atom) {
            $field = $selection->field($id);
            if (! $atom instanceof stdClass || ! is_bool($atom->present ?? null)) {
                throw ContractViolation::at(ErrorCode::UnsupportedContract, '$.fields', ViolationCode::Type);
            }
            if (! $atom->present) {
                continue;
            }
            if ($atom->kind === 'null') {
                $data[$id] = null;

                continue;
            }
            if ($field->type !== 'repeater') {
                $data[$id] = SubmissionStoredValue::atom($atom, $field);

                continue;
            }
            if ($atom->kind !== 'array' || ! is_int($atom->entries) || $atom->entries > RepeaterSchema::ENTRIES_CEILING
                || ! is_array($atom->rows) || count($atom->rows) !== $atom->entries) {
                throw ContractViolation::at(ErrorCode::Limit, '$.fields', ViolationCode::Limit);
            }
            $rows = [];
            foreach ($atom->rows as $entry) {
                if (! $entry instanceof stdClass || ! $entry->fields instanceof stdClass
                    || ($entry->kind !== 'object' && ! ($entry->kind === 'array' && ($entry->empty ?? false) === true))) {
                    throw ContractViolation::at(ErrorCode::UnsupportedContract, '$.fields', ViolationCode::Type);
                }
                $row = [];
                foreach (get_object_vars($entry->fields) as $childId => $childAtom) {
                    if (++$cells > RepeaterSchema::MAX_CELLS_PER_SUBMISSION) {
                        throw ContractViolation::at(ErrorCode::Limit, '$.fields', ViolationCode::Limit);
                    }
                    $child = $selection->field(SubmissionRowExpander::columnId($id, $childId));
                    if ($childAtom->present) {
                        $row[$childId] = $childAtom->kind === 'null' ? null : SubmissionStoredValue::atom($childAtom, $child);
                    }
                }
                $rows[] = $row;
            }
            $data[$id] = $rows;
        }

        return $data;
    }
}
