<?php

namespace App\Console\Commands\BatchFill;

use App\Models\BatchFill\BatchFillRun;
use App\Models\BatchFill\BatchFillRunItem;
use Illuminate\Console\Command;

/**
 * Keeps a run's personal data no longer than it is useful.
 *
 * A created row's answers already leave the run when its response is written.
 * The answers of rows that never became a response are kept for a while after
 * the run ends, so the owner can fix and retry them, then dropped. A whole run
 * is deleted after the longer window; a row's "last response" is read from
 * runs, so that window is what the status filter can look back over.
 */
class PruneBatchFillRuns extends Command
{
    protected $signature = 'formy:batch-fill-prune';

    protected $description = 'Drop answers of batch fill rows that never became responses, and delete old runs.';

    public function handle(): int
    {
        $failedBefore = now()->subDays((int) config('batch_fill.failed_row_retention_days', 30));
        $runsBefore = now()->subDays((int) config('batch_fill.run_retention_days', 400));

        $cleared = BatchFillRunItem::query()
            ->whereNotNull('values')
            ->whereIn('run_id', BatchFillRun::query()
                ->whereNotIn('status', BatchFillRun::ACTIVE_STATUSES)
                ->where('finished_at', '<', $failedBefore)
                ->select('id'))
            ->update(['values' => null, 'updated_at' => now()]);

        $deleted = BatchFillRun::query()
            ->whereNotIn('status', BatchFillRun::ACTIVE_STATUSES)
            ->where('finished_at', '<', $runsBefore)
            ->delete();

        $this->info(sprintf('Cleared %d row snapshot(s), deleted %d run(s).', $cleared, $deleted));

        return self::SUCCESS;
    }
}
