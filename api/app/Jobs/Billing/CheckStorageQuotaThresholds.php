<?php

namespace App\Jobs\Billing;

use App\Models\Workspace;
use App\Service\Plans\StorageQuotaAlerts;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUniqueUntilProcessing;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\Log;

/**
 * Checks a workspace's file storage against the alert thresholds right after
 * a response stored files or a signature, instead of waiting for the next
 * morning's run. The storage twin of {@see CheckSignatureQuotaThresholds}.
 *
 * Dispatched after the storing transaction commits, unique per workspace
 * until it starts, never retried and never thrown back: a missed nudge is
 * caught by the daily run, and a sync queue would otherwise surface the
 * failure on a respondent's submission.
 */
class CheckStorageQuotaThresholds implements ShouldBeUniqueUntilProcessing, ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    public int $tries = 1;

    public int $uniqueFor = 300;

    public function __construct(public readonly int $workspaceId)
    {
        $this->afterCommit();
    }

    public function uniqueId(): string
    {
        return (string) $this->workspaceId;
    }

    public function handle(StorageQuotaAlerts $alerts): void
    {
        try {
            $workspace = Workspace::find($this->workspaceId);
            if ($workspace) {
                $alerts->evaluateWorkspace($workspace);
            }
        } catch (\Throwable $e) {
            Log::error('storage_quota.write_time_check_failed', [
                'workspace_id' => $this->workspaceId,
                'error' => $e->getMessage(),
            ]);
            report($e);
        }
    }

    /**
     * Queue a check without ever failing the write that asked for it.
     */
    public static function queueFor(?int $workspaceId): void
    {
        if ($workspaceId === null) {
            return;
        }

        try {
            self::dispatch($workspaceId);
        } catch (\Throwable $e) {
            Log::error('storage_quota.write_time_dispatch_failed', [
                'workspace_id' => $workspaceId,
                'error' => $e->getMessage(),
            ]);
            report($e);
        }
    }
}
