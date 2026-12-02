<?php

namespace App\Console\Commands\Formy;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use JsonException;
use stdClass;

/**
 * Formy-only command. Writes reviewed copy into the content columns of house
 * templates from a data file such as
 * `resources/data/forms/templates/content-hotfix-2026-10-14.json`:
 *
 *     {"templates": [{"slug": "...", "columns": {"name": "...", "structure": {...}}}]}
 *
 * The template pages render their copy through the client's localized content
 * layers, while the rows behind `GET /api/templates/{slug}` were seeded
 * insert-only and never received the corrections made there since.
 *
 * Guards:
 * - Only rows no user owns (`creator_id` null) that were never edited after
 *   seeding (`updated_at` equal to `created_at`). Anything else is reported and
 *   left alone, so an edit made in the database is never overwritten.
 * - Before a row changes, the stored values of the columns about to change are
 *   kept in `template_content_snapshots`. `--rollback` puts them back, but only
 *   while the row still holds this file's values.
 * - Writes through the query builder, like SeedLocalTemplatesCommand: the model
 *   would Purify `description` and regenerate `slug`, and `updated_at` has to
 *   stay put for the row to still count as unedited.
 * - Idempotent: a row that already holds the file's values is not written.
 */
class ApplyTemplateContentCommand extends Command
{
    protected $signature = 'formy:apply-template-content
        {file : Path to the content file}
        {--dry-run : Print what would change without writing}
        {--rollback : Restore the values this file replaced}
        {--only= : Comma-separated list of slugs to consider}
    ';

    protected $description = 'Write reviewed copy into the content columns of unedited house templates (Formy).';

    public const COLUMNS = ['name', 'short_description', 'description', 'questions', 'structure'];

    private const JSON_COLUMNS = ['questions', 'structure'];

    private const JSON_FLAGS = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;

    private const MAX_DIFF_LINES = 60;

    public function handle(): int
    {
        $path = (string) $this->argument('file');

        try {
            $entries = $this->readEntries($path);
        } catch (InvalidArgumentException | JsonException $e) {
            $this->error("Invalid content file {$path}: {$e->getMessage()}");

            return self::FAILURE;
        }

        $only = array_values(array_filter(array_map('trim', explode(',', (string) $this->option('only')))));
        if ($only !== []) {
            $missing = array_diff($only, array_column($entries, 'slug'));
            if ($missing !== []) {
                $this->warn('Not in the file: ' . implode(', ', $missing));
            }
            $entries = array_values(array_filter($entries, fn (array $entry) => in_array($entry['slug'], $only, true)));
        }

        $source = pathinfo($path, PATHINFO_FILENAME);

        return $this->option('rollback')
            ? $this->rollback($entries, $source)
            : $this->apply($entries, $source);
    }

    /**
     * @param  array<int, array{slug: string, columns: array<string, mixed>}>  $entries
     */
    private function apply(array $entries, string $source): int
    {
        $dryRun = (bool) $this->option('dry-run');
        $updated = $unchanged = $skipped = 0;

        foreach ($entries as $entry) {
            ['slug' => $slug, 'columns' => $columns] = $entry;
            $row = DB::table('templates')->where('slug', $slug)->first();

            if (($reason = $this->bindingFailure($row, $entry) ?? $this->guardFailure($row)) !== null) {
                $this->line("skip {$slug}: {$reason}");
                $skipped++;

                continue;
            }

            $updates = $this->pendingUpdates($row, $columns);

            if ($updates === []) {
                $this->line("unchanged {$slug}");
                $unchanged++;

                continue;
            }

            if (($reason = $this->beforeFailure($row, $entry)) !== null) {
                $this->line("skip {$slug}: {$reason}");
                $skipped++;

                continue;
            }

            $this->line(($dryRun ? 'would update ' : 'update ') . "{$slug} (" . implode(', ', array_keys($updates)) . ')');
            foreach ($this->describeChanges($row, $columns, array_keys($updates)) as $line) {
                $this->line("  {$line}");
            }

            if (! $dryRun && ($reason = $this->write($row->id, $entry, $source)) !== null) {
                $this->line("skip {$slug}: {$reason}");
                $skipped++;

                continue;
            }

            $updated++;
        }

        $this->info(sprintf(
            '%s %d template(s), unchanged %d, skipped %d.',
            $dryRun ? 'Would update' : 'Updated',
            $updated,
            $unchanged,
            $skipped,
        ));

        return self::SUCCESS;
    }

    /**
     * @param  array<string, mixed>  $entry
     */
    private function write(int $templateId, array $entry, string $source): ?string
    {
        return DB::transaction(function () use ($templateId, $entry, $source) {
            $columns = $entry['columns'];
            $row = DB::table('templates')->where('id', $templateId)->lockForUpdate()->first();

            if (($reason = $this->bindingFailure($row, $entry) ?? $this->guardFailure($row)) !== null) {
                return $reason;
            }

            $updates = $this->pendingUpdates($row, $columns);

            if ($updates === []) {
                return 'changed while applying (already unchanged)';
            }

            if (($reason = $this->beforeFailure($row, $entry)) !== null) {
                return $reason;
            }

            DB::table('template_content_snapshots')->insert([
                'template_id' => $row->id,
                'slug' => $row->slug,
                'source' => $source,
                'columns' => json_encode(array_intersect_key((array) $row, $updates), self::JSON_FLAGS | JSON_THROW_ON_ERROR),
                'created_at' => now(),
            ]);

            DB::table('templates')->where('id', $row->id)->update($updates);

            return null;
        });
    }

    /**
     * @param  array<int, array{slug: string, columns: array<string, mixed>}>  $entries
     */
    private function rollback(array $entries, string $source): int
    {
        $dryRun = (bool) $this->option('dry-run');
        $restored = $skipped = 0;

        foreach ($entries as $entry) {
            ['slug' => $slug, 'columns' => $columns] = $entry;
            $row = DB::table('templates')->where('slug', $slug)->first();
            $reason = $this->bindingFailure($row, $entry) ?? ($row === null ? 'no templates row' : $this->rollbackBlocker($row, $columns, $source, isset($entry['expected_before'])));

            if ($reason !== null) {
                $this->line("skip {$slug}: {$reason}");
                $skipped++;

                continue;
            }

            $this->line(($dryRun ? 'would restore ' : 'restore ') . $slug);

            if (! $dryRun && ! $this->restore($row->id, $entry, $source)) {
                $this->line("skip {$slug}: changed while restoring");
                $skipped++;

                continue;
            }

            $restored++;
        }

        $this->info(sprintf('%s %d template(s), skipped %d.', $dryRun ? 'Would restore' : 'Restored', $restored, $skipped));

        return self::SUCCESS;
    }

    /**
     * @param  array<string, mixed>  $entry
     */
    private function restore(int $templateId, array $entry, string $source): bool
    {
        return DB::transaction(function () use ($templateId, $entry, $source) {
            $columns = $entry['columns'];
            $row = DB::table('templates')->where('id', $templateId)->lockForUpdate()->first();

            if ($this->bindingFailure($row, $entry) !== null || $row === null || $this->rollbackBlocker($row, $columns, $source, isset($entry['expected_before'])) !== null) {
                return false;
            }

            $snapshot = $this->latestSnapshot($row->id, $source);
            DB::table('templates')->where('id', $row->id)->update($this->snapshotColumns($snapshot));
            DB::table('template_content_snapshots')->where('id', $snapshot->id)->delete();

            return true;
        });
    }

    /**
     * @param  array<string, mixed>  $columns
     */
    private function rollbackBlocker(object $row, array $columns, string $source, bool $guarded = false): ?string
    {
        if ($row->creator_id !== null) {
            return 'owned by a user';
        }

        $snapshot = $this->latestSnapshot($row->id, $source);

        if ($snapshot === null) {
            return 'nothing to restore';
        }

        $previous = $this->snapshotColumns($snapshot);

        if ($guarded) {
            foreach ($columns as $column => $value) {
                $stored = in_array($column, self::JSON_COLUMNS, true)
                    ? json_encode($value, self::JSON_FLAGS | JSON_THROW_ON_ERROR)
                    : $value;
                $found = $this->contentHash($column, $row->{$column});
                if ($found === null || $found !== $this->contentHash($column, $stored)) {
                    return 'changed since this file was applied';
                }
            }
        }

        // Only undo our own write: once the row holds anything other than this
        // file's values, someone changed it after us and their edit wins.
        if (array_diff_key($previous, $columns) !== [] || $this->pendingUpdates($row, array_intersect_key($columns, $previous)) !== []) {
            return 'changed since this file was applied';
        }

        return null;
    }

    private function bindingFailure(?object $row, array $entry): ?string
    {
        if (! isset($entry['id'])) {
            return null;
        }

        if ($row === null || (int) $row->id !== $entry['id'] || $row->slug !== $entry['slug']) {
            return 'identity mismatch expected id ' . $entry['id'] . ', found id ' . ($row->id ?? 'missing');
        }

        return null;
    }

    private function beforeFailure(object $row, array $entry): ?string
    {
        foreach ($entry['expected_before'] ?? [] as $column => $expected) {
            $found = $this->contentHash($column, $row->{$column});
            if ($found === null || ! hash_equals($expected, $found)) {
                return "{$column} hash mismatch expected " . substr($expected, 0, 12) . ', found ' . ($found === null ? 'NULL' : substr($found, 0, 12));
            }
        }

        return null;
    }

    public function contentHash(string $column, mixed $stored): ?string
    {
        if ($stored === null) {
            return null;
        }

        return hash('sha256', in_array($column, self::JSON_COLUMNS, true) ? $this->canonicalJson($stored) : $stored);
    }

    private function latestSnapshot(int $templateId, string $source): ?object
    {
        return DB::table('template_content_snapshots')
            ->where('source', $source)
            ->where('template_id', $templateId)
            ->orderByDesc('id')
            ->first();
    }

    /**
     * @return array<string, mixed>
     */
    private function snapshotColumns(object $snapshot): array
    {
        $columns = json_decode((string) $snapshot->columns, true);

        return is_array($columns) ? array_intersect_key($columns, array_flip(self::COLUMNS)) : [];
    }

    private function guardFailure(?object $row): ?string
    {
        if ($row === null) {
            return 'no templates row';
        }

        if ($row->creator_id !== null) {
            return 'owned by a user';
        }

        if ((string) $row->updated_at !== (string) $row->created_at) {
            return 'edited after seeding (updated_at differs from created_at)';
        }

        return null;
    }

    /**
     * The columns whose stored value differs from the file, encoded for writing.
     *
     * @param  array<string, mixed>  $columns
     * @return array<string, string|null>
     */
    private function pendingUpdates(object $row, array $columns): array
    {
        $updates = [];

        foreach ($columns as $column => $value) {
            if (in_array($column, self::JSON_COLUMNS, true)) {
                $encoded = json_encode($value, self::JSON_FLAGS | JSON_THROW_ON_ERROR);

                if ($this->canonicalJson($row->{$column}) !== $this->canonicalJson($encoded)) {
                    $updates[$column] = $encoded;
                }

                continue;
            }

            if ($row->{$column} !== $value) {
                $updates[$column] = $value;
            }
        }

        return $updates;
    }

    /**
     * Key order and whitespace are not content: jsonb reorders keys on write.
     * `{}` and `[]` stay distinct, since the client reads them differently.
     */
    private function canonicalJson(mixed $json): string
    {
        if (! is_string($json)) {
            return 'null';
        }

        try {
            $decoded = json_decode($json, false, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return "invalid:{$json}";
        }

        return json_encode($this->sortKeys($decoded), self::JSON_FLAGS);
    }

    private function sortKeys(mixed $value): mixed
    {
        if ($value instanceof stdClass) {
            $properties = get_object_vars($value);
            ksort($properties, SORT_STRING);

            return (object) array_map(fn (mixed $item) => $this->sortKeys($item), $properties);
        }

        if (is_array($value)) {
            return array_map(fn (mixed $item) => $this->sortKeys($item), $value);
        }

        return $value;
    }

    /**
     * @return array<int, array{slug: string, columns: array<string, mixed>}>
     */
    private function readEntries(string $path): array
    {
        if (! is_file($path)) {
            throw new InvalidArgumentException('file not found');
        }

        // Objects stay stdClass so that an empty `{}` is written back as `{}`.
        $payload = json_decode((string) file_get_contents($path), false, 512, JSON_THROW_ON_ERROR);

        if (! $payload instanceof stdClass || ! is_array($payload->templates ?? null)) {
            throw new InvalidArgumentException('expected an object with a "templates" list');
        }

        $entries = [];

        foreach ($payload->templates as $index => $template) {
            if (! $template instanceof stdClass || array_diff(array_keys(get_object_vars($template)), ['slug', 'columns', 'id', 'expected_before']) !== []) {
                throw new InvalidArgumentException("entry {$index}: unknown entry keys");
            }
            $slug = $template->slug ?? null;
            $columns = $template->columns ?? null;

            if (! is_string($slug) || $slug === '' || ! $columns instanceof stdClass) {
                throw new InvalidArgumentException("entry {$index} needs a slug and a columns object");
            }

            if (isset($entries[$slug])) {
                throw new InvalidArgumentException("{$slug} appears more than once");
            }

            $columns = get_object_vars($columns);

            if ($columns === [] || array_diff(array_keys($columns), self::COLUMNS) !== []) {
                throw new InvalidArgumentException("{$slug}: columns must be a non-empty subset of " . implode(', ', self::COLUMNS));
            }

            foreach ($columns as $column => $value) {
                if (! $this->validColumnValue($column, $value)) {
                    throw new InvalidArgumentException("{$slug}: invalid value for {$column}");
                }
            }

            $entry = ['slug' => $slug, 'columns' => $columns];
            if (property_exists($template, 'id') !== property_exists($template, 'expected_before')) {
                throw new InvalidArgumentException("{$slug}: id and expected_before must be provided together");
            }
            if (property_exists($template, 'id')) {
                if (! is_int($template->id) || $template->id < 1) {
                    throw new InvalidArgumentException("{$slug}: id must be a positive integer");
                }
                $entry['id'] = $template->id;
            }
            if (property_exists($template, 'expected_before')) {
                if (! $template->expected_before instanceof stdClass) {
                    throw new InvalidArgumentException("{$slug}: expected_before must be an object");
                }
                $hashes = get_object_vars($template->expected_before);
                if (array_diff_key($hashes, $columns) !== [] || array_diff_key($columns, $hashes) !== []) {
                    throw new InvalidArgumentException("{$slug}: guard columns must exactly match columns");
                }
                foreach ($hashes as $hash) {
                    if (! is_string($hash) || ! preg_match('/\A[0-9a-f]{64}\z/', $hash)) {
                        throw new InvalidArgumentException("{$slug}: invalid expected_before hash");
                    }
                }
                $entry['expected_before'] = $hashes;
            }
            $entries[$slug] = $entry;
        }

        return array_values($entries);
    }

    private function validColumnValue(string $column, mixed $value): bool
    {
        return match ($column) {
            'name' => is_string($value) && trim($value) !== '' && mb_strlen($value) <= 255,
            'short_description' => is_string($value) || $value === null,
            'description' => is_string($value),
            'questions' => is_array($value),
            'structure' => $value instanceof stdClass && is_array($value->properties ?? null),
            default => false,
        };
    }

    /**
     * @param  array<string, mixed>  $columns
     * @param  array<int, string>  $changed
     * @return array<int, string>
     */
    private function describeChanges(object $row, array $columns, array $changed): array
    {
        $lines = [];

        foreach ($changed as $column) {
            if (! in_array($column, self::JSON_COLUMNS, true)) {
                $lines[] = $this->describeText($column, $row->{$column}, $columns[$column]);

                continue;
            }

            $before = count($lines);
            $old = is_string($row->{$column}) ? json_decode($row->{$column}, true) : null;
            $new = json_decode(json_encode($columns[$column], self::JSON_FLAGS), true);
            $this->diffValues($column, $old, $new, $lines);

            if (count($lines) === $before) {
                $lines[] = "{$column}: representation only ({} and [] or similar)";
            }
        }

        if (count($lines) > self::MAX_DIFF_LINES) {
            $more = count($lines) - self::MAX_DIFF_LINES;
            $lines = array_slice($lines, 0, self::MAX_DIFF_LINES);
            $lines[] = "... {$more} more difference(s)";
        }

        return $lines;
    }

    /**
     * @param  array<int, string>  $lines
     */
    private function diffValues(string $path, mixed $old, mixed $new, array &$lines): void
    {
        if ($old === $new) {
            return;
        }

        if (is_string($old) && is_string($new)) {
            $lines[] = $this->describeText($path, $old, $new);

            return;
        }

        if (is_array($old) && is_array($new)) {
            $oldIsList = array_is_list($old);
            $newIsList = array_is_list($new);

            if ($oldIsList && $newIsList) {
                $this->diffLists($path, $old, $new, $lines);

                return;
            }

            // `[]` decodes the same as an empty object, so it pairs with either.
            if ((! $oldIsList || $old === []) && (! $newIsList || $new === [])) {
                $this->diffObjects($path, $old, $new, $lines);

                return;
            }
        }

        $lines[] = "{$path}: {$this->excerpt($old)} -> {$this->excerpt($new)}";
    }

    /**
     * @param  array<string, mixed>  $old
     * @param  array<string, mixed>  $new
     * @param  array<int, string>  $lines
     */
    private function diffObjects(string $path, array $old, array $new, array &$lines): void
    {
        foreach ($new as $key => $value) {
            if (! array_key_exists($key, $old)) {
                $lines[] = "+ {$path}.{$key} = {$this->excerpt($value)}";
            }
        }

        foreach ($old as $key => $value) {
            if (! array_key_exists($key, $new)) {
                $lines[] = "- {$path}.{$key} (was {$this->excerpt($value)})";
            } else {
                $this->diffValues("{$path}.{$key}", $value, $new[$key], $lines);
            }
        }
    }

    /**
     * Lists of items with unique ids (fields, options) are compared by id, so a
     * field added in the middle reads as one addition rather than a cascade.
     *
     * @param  array<int, mixed>  $old
     * @param  array<int, mixed>  $new
     * @param  array<int, string>  $lines
     */
    private function diffLists(string $path, array $old, array $new, array &$lines): void
    {
        $oldIds = $this->uniqueIds($old);
        $newIds = $this->uniqueIds($new);

        if ($oldIds === null || $newIds === null) {
            if (count($old) !== count($new)) {
                $lines[] = "{$path}: " . count($old) . ' -> ' . count($new) . ' items';
            }

            foreach ($new as $index => $item) {
                if (array_key_exists($index, $old)) {
                    $this->diffValues("{$path}[{$index}]", $old[$index], $item, $lines);
                } else {
                    $lines[] = "+ {$path}[{$index}] = {$this->excerpt($item)}";
                }
            }

            for ($index = count($new); $index < count($old); $index++) {
                $lines[] = "- {$path}[{$index}] (was {$this->excerpt($old[$index])})";
            }

            return;
        }

        $oldById = array_combine($oldIds, $old);
        $newById = array_combine($newIds, $new);

        foreach ($newById as $id => $item) {
            if (! array_key_exists($id, $oldById)) {
                $lines[] = "+ {$path}#{$id}{$this->itemLabel($item)}";
            }
        }

        foreach ($oldById as $id => $item) {
            if (! array_key_exists($id, $newById)) {
                $lines[] = "- {$path}#{$id}{$this->itemLabel($item)}";
            }
        }

        $kept = array_values(array_intersect($oldIds, $newIds));
        if ($kept !== array_values(array_intersect($newIds, $oldIds))) {
            $lines[] = "{$path}: order changed";
        }

        foreach ($kept as $id) {
            $this->diffValues("{$path}#{$id}", $oldById[$id], $newById[$id], $lines);
        }
    }

    /**
     * @param  array<int, mixed>  $items
     * @return array<int, string>|null
     */
    private function uniqueIds(array $items): ?array
    {
        if ($items === []) {
            return [];
        }

        $ids = [];
        foreach ($items as $item) {
            if (! is_array($item) || ! is_string($item['id'] ?? null) || $item['id'] === '') {
                return null;
            }
            $ids[] = $item['id'];
        }

        return count(array_unique($ids)) === count($ids) ? $ids : null;
    }

    private function itemLabel(mixed $item): string
    {
        $type = is_array($item) && is_string($item['type'] ?? null) ? $item['type'] : null;
        $name = is_array($item) && is_string($item['name'] ?? null) ? $item['name'] : null;

        $parts = array_filter([$type, $name === null ? null : $this->excerpt($name, 60)]);

        return $parts === [] ? '' : ' (' . implode(' ', $parts) . ')';
    }

    private function describeText(string $path, mixed $old, mixed $new): string
    {
        if (! is_string($old) || ! is_string($new)) {
            return "{$path}: {$this->excerpt($old)} -> {$this->excerpt($new)}";
        }

        $a = mb_str_split($old);
        $b = mb_str_split($new);
        $max = min(count($a), count($b));
        $at = 0;

        while ($at < $max && $a[$at] === $b[$at]) {
            $at++;
        }

        $from = max(0, $at - 30);
        $window = fn (array $chars) => ($from > 0 ? '...' : '')
            . implode('', array_slice($chars, $from, 90))
            . (count($chars) > $from + 90 ? '...' : '');

        return sprintf(
            '%s: differs at char %d (length %d -> %d): %s -> %s',
            $path,
            $at,
            count($a),
            count($b),
            json_encode($window($a), self::JSON_FLAGS),
            json_encode($window($b), self::JSON_FLAGS),
        );
    }

    private function excerpt(mixed $value, int $limit = 100): string
    {
        $text = is_string($value) && $limit === 60 ? $value : json_encode($value, self::JSON_FLAGS);

        return mb_strlen((string) $text) > $limit ? mb_substr((string) $text, 0, $limit) . '...' : (string) $text;
    }
}
