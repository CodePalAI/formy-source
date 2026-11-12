<?php

namespace App\Service\Forms;

use App\Service\Forms\Computed\ComputedDisplay;

/**
 * Turns a group answer into something a person can read.
 *
 * A group answer is a list of objects keyed by child field id. Every existing
 * human-facing surface - notification email, Slack message, PDF, the answer
 * reader, the submissions table - expects a value it can print. Left to the
 * generic array handling those surfaces already have, three budget lines
 * render as `Array` or as a comma-joined run of bare values with no indication
 * of which amount belongs to which category.
 *
 * One summariser, shared, so an owner reading the email and the same owner
 * reading the PDF see the same allocations in the same order. Two copies would
 * drift, and the direction they drift in is one of them silently dropping an
 * entry.
 *
 * Reading is done against the display snapshot captured when the response was
 * collected, not today's definition, so a historical response keeps the labels
 * the respondent actually saw.
 */
class RepeaterDisplay
{
    /**
     * A single-line summary: `סעיף א: 100 | סעיף ב: 200`.
     *
     * @param  array<int, mixed>  $entries
     * @param  array<int, array<string, mixed>>  $fields  child definitions
     */
    public static function line(array $entries, array $fields, string $separator = ' | '): string
    {
        return implode($separator, self::entryLines($entries, $fields));
    }

    /**
     * The same summary with one entry per line, for surfaces with room.
     *
     * @param  array<int, mixed>  $entries
     * @param  array<int, array<string, mixed>>  $fields
     */
    public static function block(array $entries, array $fields): string
    {
        return implode("\n", self::entryLines($entries, $fields));
    }

    /**
     * One readable string per entry.
     *
     * @param  array<int, mixed>  $entries
     * @param  array<int, array<string, mixed>>  $fields
     * @return array<int, string>
     */
    public static function entryLines(array $entries, array $fields): array
    {
        $lines = [];

        foreach (self::normalize($entries) as $entry) {
            $parts = [];
            foreach (self::orderedCells($entry, $fields) as [$label, $value]) {
                $parts[] = $label === null ? $value : "{$label}: {$value}";
            }

            if ($parts !== []) {
                $lines[] = implode(', ', $parts);
            }
        }

        return $lines;
    }

    /**
     * Label/value pairs for one entry, in the group's configured order.
     *
     * Child order comes from the definition rather than from the answer's key
     * order, so two responses to the same group always read the same way even
     * if one client serialised its keys differently.
     *
     * @param  array<string, mixed>  $entry
     * @param  array<int, array<string, mixed>>  $fields
     * @return array<int, array{0: ?string, 1: string}>
     */
    public static function orderedCells(array $entry, array $fields): array
    {
        $cells = [];
        $seen = [];

        foreach ($fields as $field) {
            $id = is_array($field) && isset($field['id']) ? (string) $field['id'] : null;
            if ($id === null || !array_key_exists($id, $entry)) {
                continue;
            }

            $seen[$id] = true;
            $value = ($field['type'] ?? null) === 'computed'
                ? ComputedDisplay::text($field, $entry[$id])
                : self::cellText($entry[$id]);
            if ($value === '') {
                continue;
            }

            $label = isset($field['name']) && is_string($field['name']) && trim($field['name']) !== ''
                ? trim($field['name'])
                : null;

            $cells[] = [$label, $value];
        }

        // A cell whose child definition is gone entirely - not merely archived
        // - is still shown. Dropping it would quietly remove an answer the
        // respondent gave, which is the one thing a summary must never do.
        foreach ($entry as $id => $raw) {
            if (isset($seen[(string) $id])) {
                continue;
            }
            $value = self::cellText($raw);
            if ($value !== '') {
                $cells[] = [null, $value];
            }
        }

        return $cells;
    }

    /**
     * How many entries a respondent actually filled in.
     *
     * @param  mixed  $entries
     */
    public static function count(mixed $entries): int
    {
        return count(self::normalize(is_array($entries) ? $entries : []));
    }

    /**
     * Child schema descriptors to travel with a machine-readable payload.
     *
     * A webhook receiving `[{"cat":"a","amount":100}]` cannot tell what `cat`
     * is, and an automation author should not have to open the form editor to
     * find out. Names and types are enough to build a mapping; option catalogs
     * and validation settings are not, and would bloat every payload.
     *
     * @param  array<int, array<string, mixed>>  $fields
     * @return array<int, array{id: string, name: mixed, type: mixed}>
     */
    public static function schema(array $fields): array
    {
        $schema = [];
        foreach ($fields as $field) {
            if (!is_array($field) || !isset($field['id'])) {
                continue;
            }
            $schema[] = [
                'id' => (string) $field['id'],
                'name' => $field['name'] ?? null,
                'type' => $field['type'] ?? null,
            ];
        }

        return $schema;
    }

    /**
     * Discard anything that is not a filled entry.
     *
     * @param  array<int, mixed>  $entries
     * @return array<int, array<string, mixed>>
     */
    public static function normalize(array $entries): array
    {
        $clean = [];
        foreach ($entries as $entry) {
            if (!is_array($entry) || array_is_list($entry)) {
                continue;
            }
            foreach ($entry as $cell) {
                if (self::cellText($cell) !== '') {
                    $clean[] = $entry;
                    continue 2;
                }
            }
        }

        return $clean;
    }

    /**
     * One cell as text.
     *
     * `false` and `0` are answers, not blanks: an unchecked box in an entry
     * the respondent otherwise filled in is information.
     */
    public static function cellText(mixed $value): string
    {
        if ($value === null) {
            return '';
        }

        if (is_bool($value)) {
            return trans($value ? 'validation.yes' : 'validation.no');
        }

        if (is_array($value)) {
            $parts = array_filter(array_map([self::class, 'cellText'], $value), fn ($part) => $part !== '');

            return implode(', ', $parts);
        }

        return trim((string) $value);
    }
}
