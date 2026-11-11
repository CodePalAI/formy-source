<?php

namespace App\Service\Forms;

use Carbon\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

/**
 * Formy — progress for workspace-wide bulk form jobs.
 *
 * Bulk replace and bulk PDF export both run long enough that the browser
 * cannot hold the request open, and both need to report something more useful
 * than a spinner while they do. This is the small amount of shared state that
 * makes that possible: a cache record the job writes and the dashboard polls.
 *
 * Modelled on the submission export status record, but keyed by workspace
 * rather than by form — these jobs span a whole workspace, so a form id is not
 * a meaningful scope for either the work or its authorisation.
 *
 * Cache rather than a table on purpose: the record is worthless an hour after
 * the job ends, and a status row that outlives its usefulness is a cleanup job
 * nobody writes.
 */
class BulkFormJobStatus
{
    public const CACHE_PREFIX = 'formy_bulk_form_job';

    public const STATUS_PENDING = 'pending';

    public const STATUS_PROCESSING = 'processing';

    public const STATUS_COMPLETED = 'completed';

    public const STATUS_FAILED = 'failed';

    public const TYPE_REPLACE = 'replace';

    public const TYPE_NOTICE = 'notice';

    public const TYPE_PDF_ARCHIVE = 'pdf_archive';

    /** Putting a previous run of any of the above back. */
    public const TYPE_UNDO = 'undo';

    /** How long a finished record stays readable. */
    private const TTL_HOURS = 2;

    public static function newJobId(): string
    {
        return (string) Str::uuid();
    }

    public static function cacheKey(string $jobId): string
    {
        return self::CACHE_PREFIX . ':' . $jobId;
    }

    /**
     * Record the job as queued.
     *
     * Written by the controller before dispatch, not by the job: between the
     * HTTP response and a worker picking the job up there is a window where a
     * poll would otherwise find nothing and the dashboard would report a job
     * that does not exist.
     */
    public static function queue(string $jobId, int $workspaceId, int $userId, string $type, int $total, array $extra = []): void
    {
        self::put($jobId, array_merge($extra, [
            'job_id' => $jobId,
            'workspace_id' => $workspaceId,
            'user_id' => $userId,
            'type' => $type,
            'status' => self::STATUS_PENDING,
            'progress' => 0,
            'processed' => 0,
            'total' => $total,
            'created_at' => now()->toISOString(),
        ]));
    }

    public static function progress(string $jobId, int $processed, int $total, array $extra = []): void
    {
        // Capped below 100 so the bar cannot claim completion while the job is
        // still finishing — zipping, storing and signing all happen after the
        // last form is processed.
        $progress = $total > 0 ? (int) min(95, round($processed / $total * 95)) : 0;

        self::merge($jobId, array_merge($extra, [
            'status' => self::STATUS_PROCESSING,
            'progress' => $progress,
            'processed' => $processed,
            'total' => $total,
        ]));
    }

    public static function complete(string $jobId, array $result, ?Carbon $expiresAt = null): void
    {
        self::merge($jobId, array_merge($result, [
            'status' => self::STATUS_COMPLETED,
            'progress' => 100,
        ]), $expiresAt);
    }

    public static function fail(string $jobId, string $message): void
    {
        self::merge($jobId, [
            'status' => self::STATUS_FAILED,
            'error_message' => $message,
        ]);
    }

    public static function get(string $jobId): ?array
    {
        $record = Cache::get(self::cacheKey($jobId));

        return is_array($record) ? $record : null;
    }

    /**
     * Read a record only if it belongs to this workspace and this user.
     *
     * A job id is a UUID and therefore unguessable, but it is also the only
     * thing in the status URL — so ownership is checked here rather than
     * treating possession of the id as proof of it.
     */
    public static function getFor(string $jobId, int $workspaceId, int $userId): ?array
    {
        $record = self::get($jobId);

        if ($record === null) {
            return null;
        }

        if ((int) ($record['workspace_id'] ?? 0) !== $workspaceId) {
            return null;
        }

        if ((int) ($record['user_id'] ?? 0) !== $userId) {
            return null;
        }

        return $record;
    }

    private static function merge(string $jobId, array $values, ?Carbon $expiresAt = null): void
    {
        $existing = self::get($jobId) ?? [];

        self::put($jobId, array_merge($existing, $values), $expiresAt);
    }

    private static function put(string $jobId, array $values, ?Carbon $expiresAt = null): void
    {
        $values['updated_at'] = now()->toISOString();

        Cache::put(
            self::cacheKey($jobId),
            $values,
            $expiresAt ?? now()->addHours(self::TTL_HOURS)
        );
    }
}
