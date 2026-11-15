<?php

namespace App\Integrations\Google\Sheets;

use Illuminate\Support\Str;

/**
 * Decides what the header row of a target tab should look like, without ever
 * destroying a column somebody else put there.
 *
 * The old behaviour rewrote row 1 from the form's fields alone, on every single
 * submission. That was survivable only while Formy owned the whole spreadsheet
 * and no one else wrote to it. The moment a tab can be chosen — an existing
 * one, possibly already carrying a second form's columns or the owner's own —
 * "rewrite row 1 from my fields" silently overwrites other people's headers and
 * leaves every previously written row misaligned under the wrong titles.
 *
 * So reconciliation is additive and position-stable:
 *
 * - a column is identified by its *index*, never by its order in the form;
 * - columns Formy does not own are carried through untouched;
 * - a field first tries to reclaim the column it already owns, then to adopt an
 *   unowned column whose header matches its name, and only then appends;
 * - nothing is ever removed or reordered, so rows written earlier stay under
 *   the headers they were written for.
 *
 * Adoption-by-name is what makes two forms sharing one tab work: the second
 * form lands on the first form's `Email` column instead of adding a second one.
 */
class HeaderReconciler
{
    /**
     * Short item headers may collide with each other or with shared answers.
     * Keep a distinct label for each stable field id; never merge by its title.
     *
     * @param list<array{id: string, name: string}> $fields
     * @return list<array{id: string, name: string}>
     */
    public static function uniqueNames(array $fields): array
    {
        $reserved = array_map(fn ($field) => Str::lower(trim($field['name'])), $fields);
        $used = [];
        foreach ($fields as &$field) {
            $base = trim($field['name']) ?: $field['id'];
            $name = $base;
            $suffix = 2;
            while (in_array(Str::lower($name), $used, true)) {
                do {
                    $name = $base . ' (' . $suffix++ . ')';
                } while (in_array(Str::lower($name), $reserved, true));
            }
            $field['name'] = $name;
            $used[] = Str::lower($name);
        }
        unset($field);

        return $fields;
    }

    /**
     * @param  list<string>                                  $remoteHeaders row 1 as it exists in the sheet
     * @param  list<array{id: ?string, name: string}>        $storedColumns what we last believed row 1 was
     * @param  list<array{id: string, name: string}>         $formFields    the form's current fields
     * @return list<array{id: ?string, name: string}>
     */
    public static function reconcile(array $remoteHeaders, array $storedColumns, array $formFields, array $historicalIds = []): array
    {
        $columns = self::seedFromSheet($remoteHeaders, $storedColumns, $formFields, $historicalIds);

        // Reserve a moved column by its previous unambiguous title before a
        // new field can adopt it. This also preserves ownership during an
        // explicit switch from qualified to field-only item labels.
        foreach ($formFields as $field) {
            if (self::indexOwnedBy($columns, $field['id']) !== null) {
                continue;
            }
            $oldIndex = self::indexOwnedBy($storedColumns, $field['id']);
            if ($oldIndex === null) {
                continue;
            }
            $index = self::indexAdoptableFor($columns, [], $storedColumns[$oldIndex]['name']);
            if ($index !== null) {
                $columns[$index]['id'] = $field['id'];
            }
        }

        $claimed = [];

        foreach ($formFields as $field) {
            $index = self::indexOwnedBy($columns, $field['id']);

            if ($index === null) {
                $index = self::indexAdoptableFor($columns, $claimed, $field['name']);
            }

            if ($index === null) {
                $columns[] = ['id' => $field['id'], 'name' => $field['name']];
                $claimed[array_key_last($columns)] = true;

                continue;
            }

            // A column Formy owns is titled by its field. Re-asserting the name
            // here is what makes renaming a field rename its header instead of
            // stranding answers under the old title.
            $columns[$index] = ['id' => $field['id'], 'name' => $field['name']];
            $claimed[$index] = true;
        }

        return array_values($columns);
    }

    /**
     * The sheet is the source of truth for *what columns exist*; the stored
     * mapping is the source of truth for *which of them are ours*.
     *
     * @param  list<string>                            $remoteHeaders
     * @param  list<array{id: ?string, name: string}>  $storedColumns
     * @param  list<array{id: string, name: string}>   $formFields
     * @return list<array{id: ?string, name: string}>
     */
    private static function seedFromSheet(array $remoteHeaders, array $storedColumns, array $formFields, array $historicalIds): array
    {
        $fieldNames = [];
        foreach ($formFields as $field) {
            $fieldNames[$field['id']] = $field['name'];
        }

        $width = max(count($remoteHeaders), count($storedColumns));
        $columns = [];
        $historical = [];

        for ($index = 0; $index < $width; $index++) {
            $stored = $storedColumns[$index] ?? null;
            $remote = $remoteHeaders[$index] ?? null;

            $ownerId = is_array($stored) && isset($stored['id']) && is_string($stored['id'])
                ? $stored['id']
                : null;
            $retiredId = $stored['retired_id'] ?? null;

            // Pending snapshots and moved paths retain their historical identity,
            // but never become live fields merely because a queued answer needs them.
            if ($ownerId !== null && !array_key_exists($ownerId, $fieldNames)) {
                if (in_array($ownerId, $historicalIds, true)) {
                    $retiredId = $ownerId;
                }
                foreach (array_keys($fieldNames) as $fieldId) {
                    if (str_starts_with($fieldId, SpreadsheetManager::CHILD_COLUMN_PREFIX)
                        && str_ends_with($fieldId, ':' . $ownerId)) {
                        $retiredId = $ownerId;
                        break;
                    }
                }
                $ownerId = null;
            }

            if ($retiredId !== null) {
                $historical[] = ['id' => $retiredId, 'name' => (string) ($stored['name'] ?? ''), 'index' => $index];
            }

            if ($ownerId !== null && !self::stillOurs($remote, $stored['name'] ?? '', $fieldNames[$ownerId] ?? null, $remoteHeaders)) {
                $ownerId = null;
            }

            $columns[] = [
                'id' => $ownerId,
                'name' => $remote ?? (is_array($stored) ? (string) ($stored['name'] ?? '') : ''),
            ];
        }

        foreach ($historical as $field) {
            $matches = array_keys(array_filter($remoteHeaders, fn ($header) => self::matches($header, $field['name'])));
            // An unused historical column can stay in its known slot beside a
            // same-title live field. A saved answer needing it still requires proof.
            if (count($matches) > 1 && !in_array($field['id'], $historicalIds, true)
                && in_array($field['index'], $matches, true)) {
                $matches = [$field['index']];
            }
            if (count($matches) !== 1 || ($columns[$matches[0]]['id'] ?? null) !== null) {
                throw new SheetsPreparationFailed(
                    'A historical column was changed or its identity is ambiguous. Restore its recorded header before delivering saved responses; no rows were sent.',
                    'legacy_payload_unprojectable'
                );
            }
            $index = $matches[0];
            if (isset($fieldNames[$field['id']])) {
                $columns[$index]['id'] = $field['id'];
            } else {
                $columns[$index]['retired_id'] = $field['id'];
            }
        }

        return $columns;
    }

    public static function assertHistoricalColumn(array $headers, array $historical, int $index): void
    {
        $matches = array_keys(array_filter($headers, fn ($header) => self::matches($header, $historical['name'])));
        if (count($matches) !== 1 || $matches[0] !== $index) {
            throw new SheetsPreparationFailed(
                'A historical column header is ambiguous. No saved response rows were sent.',
                'legacy_payload_unprojectable'
            );
        }
    }

    /**
     * Ownership of an index survives only while the sheet still shows the title
     * we expect there. If the owner rebuilt the sheet with different columns,
     * our stored index now points at unrelated data, and quietly writing
     * answers into it would corrupt their spreadsheet. Releasing the claim lets
     * the field adopt or append instead.
     */
    private static function stillOurs(?string $remote, string $storedName, ?string $currentFieldName, array $remoteHeaders): bool
    {
        if ($remote !== null && self::matches($remote, $storedName)) {
            return true;
        }

        // A previous title elsewhere is evidence of a move, even if this slot
        // is now blank or happens to match the field's newly chosen name.
        foreach ($remoteHeaders as $header) {
            if (self::matches($header, $storedName)) {
                return false;
            }
        }

        if ($remote === null || trim($remote) === '') {
            return true;
        }

        return $currentFieldName !== null && self::matches($remote, $currentFieldName);
    }

    /**
     * @param list<array{id: ?string, name: string}> $columns
     */
    private static function indexOwnedBy(array $columns, string $fieldId): ?int
    {
        foreach ($columns as $index => $column) {
            if (($column['id'] ?? null) === $fieldId) {
                return $index;
            }
        }

        return null;
    }

    /**
     * @param list<array{id: ?string, name: string}> $columns
     * @param array<int, true>                       $claimed
     */
    private static function indexAdoptableFor(array $columns, array $claimed, string $fieldName): ?int
    {
        $matches = [];
        foreach ($columns as $index => $column) {
            if (isset($claimed[$index]) || ($column['id'] ?? null) !== null || isset($column['retired_id'])) {
                continue;
            }

            if (self::matches($column['name'] ?? '', $fieldName)) {
                $matches[] = $index;
            }
        }

        return count($matches) === 1 ? $matches[0] : null;
    }

    /**
     * Header text is typed by hand and pasted from elsewhere, so it arrives
     * with stray whitespace and inconsistent case. Matching on the trimmed,
     * case-folded text is what stops "Email " and "email" becoming two columns.
     */
    private static function matches(string $left, string $right): bool
    {
        $left = trim($left);
        $right = trim($right);

        if ($left === '' || $right === '') {
            return false;
        }

        return Str::lower($left) === Str::lower($right);
    }
}
