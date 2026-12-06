<?php

namespace App\Service\Forms;

/**
 * Turns one response into the rows an analytical destination should receive.
 *
 * A spreadsheet is a grid, and a response containing a repeatable group is not
 * one. Three budget allocations on a single invoice have to become either one
 * cell holding a summary, or three rows repeating everything else - and which
 * of those is right depends entirely on what the owner does with the sheet.
 * Somebody eyeballing responses wants one row per response. Somebody running a
 * pivot over budget categories wants one row per allocation, because a pivot
 * cannot see inside a summary cell.
 *
 * So the choice is the caller's, and this class is the one place that knows
 * how to honour it. The Google Sheets writer and the CSV/Excel writer both go
 * through here, which is the point: an owner who reconciles an export against
 * their sheet must not find the two disagree about how many rows a response
 * is.
 *
 * Deliberately a pure transformation - no database, no network, no signed URL
 * minting. The caller resolves file links and display values once per response
 * and passes them in. That is not tidiness: file links are minted with an
 * expiry, and generating them inside a per-item loop would mint one per
 * allocation and make a five-line invoice five times as expensive to export.
 *
 * Typed values survive to the destination. A number stays a number here; only
 * the writer that knows whether its destination has cell types decides to
 * stringify. Flattening to strings at this layer is how a spreadsheet ends up
 * unable to sum its own amount column.
 */
class SubmissionRowExpander
{
    /**
     * Column id separator: `allocations::amount`.
     *
     * Two colons rather than a dot, because dots are how nested paths are
     * addressed elsewhere and a column id is not a path. Field ids are
     * generated without colons, so this cannot collide with a real id.
     */
    public const SEPARATOR = '::';

    /**
     * Logical id of the per-response reference column.
     */
    public const REFERENCE_COLUMN = 'formy-response-ref';

    /**
     * Logical id of the one-based item number column.
     */
    public const ITEM_NUMBER_COLUMN = 'formy-item-number';

    /**
     * Column definitions for a projection.
     *
     * @param  array<int, array<string, mixed>>  $properties  form properties, in author order
     * @param  string|null  $itemGroupId  the group that controls row expansion, or null for one row per response
     * @param  callable(array<string,mixed>): bool  $includes  whether a top-level property is in scope
     * @return array<int, array{id: string, label: string, type: string, group_id?: string, child_id?: string}>
     */
    public static function columns(
        array $properties,
        ?string $itemGroupId,
        callable $includes,
    ): array {
        $columns = [];

        foreach ($properties as $property) {
            if (!is_array($property) || !filled($property['id'] ?? null)) {
                continue;
            }

            $id = (string) $property['id'];
            $isItemGroup = $itemGroupId !== null && $id === $itemGroupId;

            if (!$isItemGroup && !$includes($property)) {
                continue;
            }

            if (!$isItemGroup) {
                // Every other group - and there may be several - stays a
                // single summary cell. Expanding two groups at once would
                // produce their Cartesian product, which is not a report of
                // anything that happened.
                $columns[] = [
                    'id' => $id,
                    'label' => (string) ($property['name'] ?? $id),
                    'type' => (string) ($property['type'] ?? 'text'),
                ];
                continue;
            }

            // The item group contributes one column per child instead of one
            // column for itself.
            foreach (RepeaterArchivist::allFields($property) as $child) {
                if (!filled($child['id'] ?? null)) {
                    continue;
                }

                $columns[] = [
                    'id' => self::columnId($id, (string) $child['id']),
                    'label' => self::childLabel($property, $child),
                    'type' => (string) ($child['type'] ?? 'text'),
                    'group_id' => $id,
                    'child_id' => (string) $child['id'],
                ];
            }
        }

        return $columns;
    }

    /**
     * Expand one response into rows.
     *
     * @param  array<string, mixed>  $values  resolved values keyed by field id; a
     *                                       group's value is its list of entries
     * @param  array<int, array<string, mixed>>  $columns  from `columns()`
     * @param  string|null  $itemGroupId
     * @param  array<string, mixed>  $shared  values repeated on every row, keyed by column id
     * @return array<int, array<string, mixed>>  rows keyed by column id
     */
    public static function rows(
        array $values,
        array $columns,
        ?string $itemGroupId,
        array $shared = [],
    ): array {
        $entries = $itemGroupId === null
            ? []
            : RepeaterDisplay::normalize(is_array($values[$itemGroupId] ?? null) ? $values[$itemGroupId] : []);

        // An optional group nobody filled in still produced a response, and
        // that response has an invoice total, a supplier and a date on it.
        // Emitting no rows would delete it from the report.
        $count = max(1, count($entries));

        $rows = [];
        for ($index = 0; $index < $count; $index++) {
            $entry = $entries[$index] ?? null;
            $row = $shared;

            foreach ($columns as $column) {
                $id = $column['id'];

                if (isset($column['child_id'])) {
                    // No entry means the group was empty: blank item cells and
                    // no item number, so a reader can tell "no allocations"
                    // from "allocation one of one".
                    $row[$id] = $entry === null ? null : ($entry[$column['child_id']] ?? null);
                    continue;
                }

                $row[$id] = $values[$id] ?? null;
            }

            if ($entry !== null) {
                $row[self::ITEM_NUMBER_COLUMN] = $index + 1;
            }

            $rows[] = $row;
        }

        return $rows;
    }

    /**
     * How many rows a response will produce under a given projection.
     *
     * Lets a caller check a destination's size budget before building
     * anything, rather than after.
     */
    public static function rowCount(array $values, ?string $itemGroupId): int
    {
        if ($itemGroupId === null) {
            return 1;
        }

        $entries = is_array($values[$itemGroupId] ?? null) ? $values[$itemGroupId] : [];

        return max(1, RepeaterDisplay::count($entries));
    }

    public static function columnId(string $groupId, string $childId): string
    {
        return $groupId . self::SEPARATOR . $childId;
    }

    /**
     * @return array{0: string, 1: string}|null
     */
    public static function splitColumnId(string $columnId): ?array
    {
        $position = strpos($columnId, self::SEPARATOR);
        if ($position === false) {
            return null;
        }

        return [
            substr($columnId, 0, $position),
            substr($columnId, $position + strlen(self::SEPARATOR)),
        ];
    }

    /**
     * Child headers are group-prefixed.
     *
     * A sheet with columns called "Category" and "Amount" gives no clue which
     * question they came from, and two groups on the same form would collide
     * outright. Prefixing is also what makes a header recognisable when the
     * owner reorders columns by hand.
     */
    private static function childLabel(array $group, array $child): string
    {
        $groupName = is_string($group['name'] ?? null) && trim($group['name']) !== ''
            ? trim($group['name'])
            : (string) $group['id'];

        $childName = is_string($child['name'] ?? null) && trim($child['name']) !== ''
            ? trim($child['name'])
            : (string) $child['id'];

        return $groupName . ' - ' . $childName;
    }
}
