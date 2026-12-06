<?php

namespace App\Service\Storage;

use App\Models\Forms\Form;
use App\Models\Forms\FormDocumentSource;
use App\Models\Workspace;
use App\Service\Forms\Submissions\Files\SubmissionFileException;
use App\Service\Forms\Submissions\Files\SubmissionFileFailure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * Composes legacy committed usage and the separate native file inventory budget.
 *
 * Submission uploads, signatures, and original document PDFs are attributable
 * to a workspace through their owning form. Original sources remain metered
 * after replacement or detachment because signed snapshots may reference them.
 * Standalone form assets (cover/logo) are intentionally not metered.
 *
 * Legacy add/remove/recalculate affect only `workspaces.storage_used_bytes`.
 * Managed committed bytes and pending reservations are durable, separately
 * serialized values. A legacy recount cannot reset or double-count either.
 */
class WorkspaceStorageService
{
    private const MAX_MANAGED_BYTES = 9007199254740991;
    private const PROJECTION_BATCH = 500;

    /**
     * Atomically add bytes to a workspace's storage counter.
     */
    public static function add(?int $workspaceId, int $bytes): void
    {
        if (!$workspaceId || $bytes <= 0) {
            return;
        }
        Workspace::whereKey($workspaceId)->increment('storage_used_bytes', $bytes);
    }

    /**
     * Atomically subtract bytes from a workspace's storage counter, floored at
     * zero so pre-existing drift can never push the counter negative.
     *
     * Expressed as a CASE rather than GREATEST/MAX because those spell the same
     * operation differently across drivers; CASE is portable, which keeps this
     * path exercisable by the test suite instead of only in production.
     */
    public static function remove(?int $workspaceId, int $bytes): void
    {
        if (!$workspaceId || $bytes <= 0) {
            return;
        }
        $bytes = (int) $bytes;
        Workspace::whereKey($workspaceId)->update([
            'storage_used_bytes' => DB::raw(
                "CASE WHEN storage_used_bytes < {$bytes} THEN 0 ELSE storage_used_bytes - {$bytes} END"
            ),
        ]);
    }

    public static function usedBytes(Workspace $workspace): int
    {
        return (int) ($workspace->storage_used_bytes ?? 0)
            + ($workspace->exists ? self::managedCommittedBytes($workspace->id) : 0);
    }

    public static function managedCommittedBytes(int $workspaceId): int
    {
        return self::managedBytes($workspaceId, 'committed_bytes');
    }

    /**
     * @param list<int> $workspaceIds
     * @return array<int, int>
     */
    public static function managedCommittedBytesFor(array $workspaceIds): array
    {
        if (!array_is_list($workspaceIds)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
        foreach ($workspaceIds as $id) {
            if (!is_int($id) || $id < 1) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
            }
        }
        $values = array_fill_keys($workspaceIds, 0);
        foreach (array_chunk(array_keys($values), self::PROJECTION_BATCH) as $ids) {
            $rows = DB::table('submission_file_budgets')->whereIn('workspace_id', $ids)
                ->get(['workspace_id', 'committed_bytes']);
            foreach ($rows as $row) {
                $values[$row->workspace_id] = self::checkedManagedBytes($row->committed_bytes);
            }
        }

        return $values;
    }

    /**
     * Aggregates extant workspaces only; orphan budgets remain separate erasure accounting.
     *
     * @return array{total_bytes: int, max_bytes: int, consuming_workspaces: int, top: list<array{key: string, label: string, count: int}>}
     */
    public static function committedUsageSummary(int $limit): array
    {
        if ($limit < 1 || $limit > 100) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
        $workspaces = Workspace::query()->leftJoin(
            'submission_file_budgets as native_file_usage',
            'workspaces.id',
            '=',
            'native_file_usage.workspace_id',
        )->select(['workspaces.id', 'workspaces.name'])
            ->selectRaw('COALESCE(workspaces.storage_used_bytes, 0) + COALESCE(native_file_usage.committed_bytes, 0) AS committed_bytes')
            ->selectRaw('CASE WHEN native_file_usage.workspace_id IS NOT NULL AND (native_file_usage.committed_bytes IS NULL'
                .' OR native_file_usage.committed_bytes < 0 OR native_file_usage.committed_bytes > '.self::MAX_MANAGED_BYTES
                .' OR native_file_usage.committed_bytes <> CAST(native_file_usage.committed_bytes AS BIGINT))'
                .' THEN 1 ELSE 0 END AS invalid_usage');
        $query = DB::query()->fromSub($workspaces, 'workspace_storage');
        $summary = (clone $query)->selectRaw(
            'COALESCE(SUM(committed_bytes), 0) AS total_bytes, COALESCE(MAX(committed_bytes), 0) AS max_bytes,'
            .' COALESCE(SUM(CASE WHEN committed_bytes > 0 THEN 1 ELSE 0 END), 0) AS consuming,'
            .' COALESCE(SUM(invalid_usage), 0) AS invalid_usage',
        )->first();
        if (self::projectionInteger($summary->invalid_usage) !== 0) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }
        $top = (clone $query)->where('committed_bytes', '>', 0)->orderByDesc('committed_bytes')->orderBy('id')
            ->limit($limit)->get()->map(function ($row): array {
                if (self::projectionInteger($row->invalid_usage) !== 0) {
                    throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
                }

                return [
                    'key' => (string) $row->id, 'label' => (string) ($row->name ?? ''),
                    'count' => self::projectionInteger($row->committed_bytes),
                ];
            })->all();

        return [
            'total_bytes' => self::projectionInteger($summary->total_bytes),
            'max_bytes' => self::projectionInteger($summary->max_bytes),
            'consuming_workspaces' => self::projectionInteger($summary->consuming),
            'top' => $top,
        ];
    }

    /** Pending reservations are not reported as committed customer usage. */
    public static function pendingBytes(int $workspaceId): int
    {
        return self::managedBytes($workspaceId, 'pending_bytes');
    }

    private static function managedBytes(int $workspaceId, string $column): int
    {
        $value = DB::table('submission_file_budgets')->where('workspace_id', $workspaceId)->value($column);
        if ($value === null) {
            return 0;
        }
        return self::checkedManagedBytes($value);
    }

    private static function checkedManagedBytes(mixed $value): int
    {
        if (!is_int($value) || $value < 0 || $value > self::MAX_MANAGED_BYTES) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }

        return $value;
    }

    private static function projectionInteger(mixed $value): int
    {
        if ((!is_int($value) && !is_string($value))
            || ($integer = filter_var($value, FILTER_VALIDATE_INT)) === false) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }

        return $integer;
    }

    /**
     * Sum the byte size a submission payload would persist to permanent storage
     * (file uploads + signatures). Used to pre-flight the storage quota before
     * a submission is accepted, while the files are still in tmp.
     */
    public static function incomingSubmissionBytes(Form $form, array $data): int
    {
        $fileFields = collect($form->properties ?? [])
            ->filter(fn ($p) => in_array($p['type'] ?? null, ['files', 'signature'], true)
                || (($p['type'] ?? null) === 'url' && ($p['file_upload'] ?? false)))
            ->keyBy('id');

        $total = 0;
        foreach ($data as $key => $value) {
            if (empty($value) || !isset($fileFields[$key])) {
                continue;
            }
            $type = $fileFields[$key]['type'] ?? null;
            foreach (is_array($value) ? $value : [$value] as $entry) {
                if (!is_string($entry) || $entry === '') {
                    continue;
                }
                if ($type === 'signature') {
                    // Signatures arrive as a base64 data URL ("data:image/png;base64,....").
                    $parts = explode(',', $entry);
                    if (isset($parts[1])) {
                        $total += (int) floor(strlen($parts[1]) * 3 / 4);
                    }
                    continue;
                }
                $parser = StorageFileNameParser::parse($entry);
                if ($parser && $parser->uuid) {
                    $tmpPath = FileUploadPathService::resolveTmpFileUploadPath($parser->uuid, $form, (string) $key);
                    if (Storage::exists($tmpPath)) {
                        $total += (int) Storage::size($tmpPath);
                    }
                }
            }
        }

        return $total;
    }

    /**
     * Recompute a workspace's storage counter from the authoritative on-disk
     * submission files (drift repair). Includes soft-deleted forms whose files
     * still physically occupy storage. Returns the recomputed total.
     */
    public static function recalculate(Workspace $workspace): int
    {
        $total = 0;

        Form::withTrashed()
            ->where('workspace_id', $workspace->id)
            ->select('id')
            ->chunkById(200, function ($forms) use (&$total) {
                foreach ($forms as $form) {
                    $dir = FileUploadPathService::getFileUploadPath($form->id);
                    foreach (Storage::files($dir) as $file) {
                        $total += (int) Storage::size($file);
                    }
                    foreach (FormDocumentSource::where('form_id', $form->id)->get() as $source) {
                        $pdfStorage = Storage::disk($source->disk);
                        $path = \App\Services\Pdf\FormDocumentTemplate::path($form->id, $source->id);
                        if ($pdfStorage->exists($path)) {
                            $total += (int) $pdfStorage->size($path);
                        }
                    }
                }
            });

        $workspace->forceFill(['storage_used_bytes' => $total])->saveQuietly();

        return $total;
    }
}
