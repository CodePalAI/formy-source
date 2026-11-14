<?php

namespace App\Jobs\Billing;

use App\Models\Workspace;
use App\Service\Plans\SignatureQuotaAlerts;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUniqueUntilProcessing;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\Log;

/**
 * Checks a workspace's signed-document balance against the alert thresholds
 * right after a write consumed a document, instead of waiting for the next
 * morning's run.
 *
 * Dispatched after the consuming transaction commits, so the count includes
 * the document that triggered it. Unique per workspace until it starts: a bulk
 * send that routes two hundred documents queues one check, not two hundred,
 * and a document consumed while a check is running queues the next one.
 *
 * Never retried and never thrown back: an alert that did not go out is a
 * missed nudge that the daily run will still catch, and a sync queue would
 * otherwise surface the failure on a respondent's submission.
 */
class CheckSignatureQuotaThresholds implements ShouldBeUniqueUntilProcessing, ShouldQueue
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

    public function handle(SignatureQuotaAlerts $alerts): void
    {
        try {
            $workspace = Workspace::find($this->workspaceId);
            if ($workspace) {
                $alerts->evaluateWorkspace($workspace);
            }
        } catch (\Throwable $e) {
            Log::error('signature_quota.write_time_check_failed', [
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
            Log::error('signature_quota.write_time_dispatch_failed', [
                'workspace_id' => $workspaceId,
                'error' => $e->getMessage(),
            ]);
            report($e);
        }
    }
}
