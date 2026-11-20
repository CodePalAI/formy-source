<?php

namespace App\Services\BatchFill;

/**
 * How a response says it was made by batch fill: which run, which row of the
 * list, and who ran it. Read from the submission's `meta.batch_fill`, which
 * the pipeline writes once, when the response is created.
 */
final class BatchFillProvenance
{
    /**
     * The flattened column id the responses table and exports use, namespaced
     * under `meta.` like campaign attribution so it can never collide with a
     * form field.
     */
    public const COLUMN_ID = 'meta.batch_fill';

    /**
     * @param  array<string, mixed>|null  $meta
     * @return array{run: ?string, row: ?string, created_by: array{id: ?int, name: ?string}}|null
     */
    public static function fromMeta(?array $meta): ?array
    {
        $record = $meta['batch_fill'] ?? null;
        if (!is_array($record)) {
            return null;
        }

        $userId = is_numeric($record['by'] ?? null) ? (int) $record['by'] : null;

        return [
            'run' => is_string($record['run'] ?? null) ? $record['run'] : null,
            'row' => is_string($record['row'] ?? null) ? $record['row'] : null,
            'created_by' => ['id' => $userId, 'name' => self::name($userId)],
        ];
    }

    /**
     * The table cell and export value: who created it, or that batch fill did
     * when that person has since left.
     *
     * @param  array<string, mixed>|null  $meta
     */
    public static function display(?array $meta): ?string
    {
        $provenance = self::fromMeta($meta);
        if ($provenance === null) {
            return null;
        }

        return $provenance['created_by']['name'] ?? trans('messages.form_submission.batch_fill_former_member');
    }

    public static function label(): string
    {
        return trans('messages.form_submission.batch_fill_column');
    }

    private static function name(?int $userId): ?string
    {
        if ($userId === null) {
            return null;
        }
        $container = app();
        $container->scopedIf(BatchFillCreatorNames::class);

        return $container->make(BatchFillCreatorNames::class)->get($userId);
    }
}
