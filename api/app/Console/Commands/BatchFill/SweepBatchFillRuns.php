<?php

namespace App\Console\Commands\BatchFill;

use App\Jobs\BatchFill\ProcessBatchFillRun;
use App\Models\BatchFill\BatchFillRun;
use Illuminate\Console\Command;

/**
 * Picks up runs nothing is working on.
 *
 * A worker killed mid-slice leaves its run reading "running" with no job left
 * to continue it, and a delayed resume can be lost with the queue it waited
 * in. Every run is safe to hand to a fresh job at any time, because the
 * runner only ever writes rows that are still pending.
 */
class SweepBatchFillRuns extends Command
{
    protected $signature = 'formy:batch-fill-sweep';

    protected $description = 'Continue batch fill runs whose worker stopped, and runs whose hourly pause is over.';

    public function handle(): int
    {
        $stale = now()->subMinutes((int) config('batch_fill.stale_after_minutes', 10));

        $ids = BatchFillRun::query()
            ->where(function ($query) use ($stale) {
                $query->whereIn('status', [BatchFillRun::STATUS_QUEUED, BatchFillRun::STATUS_RUNNING])
                    ->where(fn ($inner) => $inner->whereNull('heartbeat_at')->where('created_at', '<', $stale)
                        ->orWhere('heartbeat_at', '<', $stale));
            })
            ->orWhere(function ($query) {
                $query->where('status', BatchFillRun::STATUS_PAUSED)
                    ->where('pause_reason', BatchFillRun::PAUSE_INVITE_CAP)
                    ->where('resume_at', '<=', now());
            })
            ->orderBy('id')
            ->limit(200)
            ->pluck('id');

        foreach ($ids as $id) {
            ProcessBatchFillRun::dispatch((int) $id);
        }

        $this->info(sprintf('Dispatched %d batch fill run(s).', $ids->count()));

        return self::SUCCESS;
    }
}
