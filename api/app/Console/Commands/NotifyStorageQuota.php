<?php

namespace App\Console\Commands;

use App\Models\StorageQuotaNotification;
use App\Models\Workspace;
use App\Service\Plans\StorageQuotaAlerts;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Tell an account owner when a workspace's file storage is running out,
 * before a respondent's files or signature are refused.
 *
 * The storage is checked after each response that stores files or a
 * signature ({@see \App\Jobs\Billing\CheckStorageQuotaThresholds}); this daily
 * run is the backstop for everything else that fills it (a document's PDF, a
 * file replaced in a saved response, a plan that got smaller). Both go
 * through {@see StorageQuotaAlerts}, whose unique index keeps them from ever
 * sending the same warning twice.
 *
 * Only workspaces that could be over a threshold are read: those storing at
 * least the lowest threshold of the smallest limit any plan has, and those
 * already warned, whose warning may need to re-arm.
 */
class NotifyStorageQuota extends Command
{
    protected $signature = 'formy:notify-storage-quota
                            {--dry-run : Report what would be sent without sending or recording anything}';

    protected $description = 'Warn account owners whose workspace storage is running low';

    public function handle(StorageQuotaAlerts $alerts): int
    {
        $thresholds = StorageQuotaAlerts::thresholds();
        if ($thresholds === []) {
            $this->info('storage quota alerts: no thresholds configured, nothing to do');

            return self::SUCCESS;
        }

        $dryRun = (bool) $this->option('dry-run');
        $sent = 0;
        $skipped = 0;

        Workspace::query()
            ->whereIn('id', $this->candidates(min($thresholds)))
            ->chunkById(200, function ($workspaces) use ($alerts, $dryRun, &$sent, &$skipped): void {
                foreach ($workspaces as $workspace) {
                    $result = $alerts->evaluateWorkspace($workspace, $dryRun);

                    if ($result !== null && $dryRun) {
                        $this->line("would warn user {$result['user_id']} about workspace {$result['workspace_id']}: {$result['used']}/{$result['limit']} bytes ({$result['percent']}%) at {$result['threshold']}%");
                    }

                    $result !== null ? $sent++ : $skipped++;
                }
            });

        $prefix = $dryRun ? 'storage quota alerts (dry run)' : 'storage quota alerts';
        $this->info("{$prefix}: {$sent} sent, {$skipped} skipped");

        return self::SUCCESS;
    }

    /**
     * @return list<int>
     */
    private function candidates(int $lowestThreshold): array
    {
        $smallestLimit = collect((array) config('plans.tiers', []))
            ->map(fn ($tier) => $tier['limits']['workspace_storage_bytes'] ?? null)
            ->filter(fn ($limit) => is_numeric($limit) && (int) $limit > 0)
            ->map(fn ($limit): int => (int) $limit)
            ->min();

        $ids = collect();
        if ($smallestLimit !== null) {
            $floor = intdiv($smallestLimit * $lowestThreshold, 100);
            $ids = DB::table('workspaces')
                ->leftJoin('submission_file_budgets', 'submission_file_budgets.workspace_id', '=', 'workspaces.id')
                ->whereRaw('COALESCE(workspaces.storage_used_bytes, 0) + COALESCE(submission_file_budgets.committed_bytes, 0) >= ?', [$floor])
                ->pluck('workspaces.id');
        }

        return $ids
            ->merge(StorageQuotaNotification::query()->distinct()->pluck('workspace_id'))
            ->map(fn ($id): int => (int) $id)
            ->unique()
            ->values()
            ->all();
    }
}
