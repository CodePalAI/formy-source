<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Makes sure every run reaches an end, whatever happens to its workers.
 *
 * A documents worker that dies mid-document leaves its job reserved for the
 * queue's `retry_after` (an hour), so its item would sit in "processing" and
 * the run's progress bar would never finish. Every minute, and whenever
 * someone polls a run's progress, this:
 *
 *  - grades red any item processing for longer than any job may run
 *    (`studio.runs.processing_timeout_minutes`), with a message saying it can
 *    be run again (`POST /runs/{id}/retry-failed`);
 *  - closes a run whose batch has nothing left to do, so its status, counts
 *    and email happen even when the batch's own callback never fires;
 *  - closes a preview, a plan compile or an occurrence classification that
 *    stopped hearing from its job.
 *
 * The late job, if it ever comes back, finds its item no longer pending and
 * does nothing.
 */
class StudioWatchdog
{
    public function __construct(private StudioRunService $runs)
    {
    }

    /**
     * @return array{reaped: int, finalized: int, previews: int, plans: int}
     */
    public function sweep(?StudioRun $only = null): array
    {
        $result = ['reaped' => 0, 'finalized' => 0, 'previews' => 0, 'plans' => 0];
        $timeout = (int) config('studio.runs.processing_timeout_minutes', 6);
        $stale = now()->subMinutes($timeout);

        $result['reaped'] = $this->markRed(
            StudioRunItem::query()
                ->where(fn ($query) => $query->where('started_at', '<', $stale)->orWhereNull('started_at'))
                ->when($only !== null, fn ($query) => $query->where('run_id', $only->id)),
            StudioRunItem::STATUS_PROCESSING,
        );

        $runs = StudioRun::query()
            ->where(fn ($query) => $query
                ->whereIn('status', [StudioRun::STATUS_RUNNING, StudioRun::STATUS_PREVIEWING, StudioRun::STATUS_PLANNING])
                ->orWhere('occurrences_status', 'classifying'))
            ->when($only !== null, fn ($query) => $query->whereKey($only->id))
            ->limit(200)
            ->get();

        foreach ($runs as $run) {
            try {
                if ($run->status === StudioRun::STATUS_RUNNING && $this->closeRun($run, $stale)) {
                    $result['finalized']++;
                }
                if ($run->status === StudioRun::STATUS_PREVIEWING && $this->closePreview($run, $stale)) {
                    $result['previews']++;
                }
                if ($this->closePlan($run)) {
                    $result['plans']++;
                }
            } catch (Throwable $exception) {
                Log::warning('Studio watchdog could not close a run', ['run_id' => $run->id, 'error' => $exception->getMessage()]);
            }
        }

        return $result;
    }

    /**
     * Grade red, with the "timed out, run it again" message, every item the
     * query still finds pending or processing.
     */
    private function markRed(Builder $items, string $status): int
    {
        $message = trans('studio.qa.timed_out', [], 'he');

        return $items->where('status', $status)->update([
            'status' => StudioRunItem::STATUS_RED,
            'grade' => StudioRunItem::GRADE_RED,
            'error' => $message,
            'qa' => json_encode([
                'grade' => StudioRunItem::GRADE_RED,
                'reasons_he' => [$message, trans('studio.qa.original_kept', [], 'he')],
                'reason_codes' => ['timeout'],
                'checks' => [],
                'timed_out' => true,
            ], JSON_UNESCAPED_UNICODE),
            'finished_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * Close a run that has nothing left to process: no item processing, and
     * either nothing pending or a batch that will never run what is.
     */
    private function closeRun(StudioRun $run, \Carbon\CarbonInterface $stale): bool
    {
        $items = StudioRunItem::query()->where('run_id', $run->id)->where('is_preview', false);

        if ((clone $items)->where('status', StudioRunItem::STATUS_PROCESSING)->exists()) {
            return false;
        }

        $pending = (clone $items)->where('status', StudioRunItem::STATUS_PENDING);

        if ($pending->exists()) {
            $batch = $run->batch_id !== null ? Bus::findBatch($run->batch_id) : null;
            $abandoned = $batch === null
                ? $run->started_at !== null && $run->started_at->lt($stale)
                : ($batch->finished() || $batch->cancelled() || $batch->pendingJobs <= 0);

            if (! $abandoned) {
                return false;
            }

            $this->markRed(clone $pending, StudioRunItem::STATUS_PENDING);
        }

        $this->runs->finalize($run->id);

        return true;
    }

    private function closePreview(StudioRun $run, \Carbon\CarbonInterface $stale): bool
    {
        $items = StudioRunItem::query()->where('run_id', $run->id)->where('is_preview', true);

        $this->markRed((clone $items)->where('created_at', '<', $stale), StudioRunItem::STATUS_PENDING);

        if ((clone $items)->whereIn('status', [StudioRunItem::STATUS_PENDING, StudioRunItem::STATUS_PROCESSING])->exists()) {
            return false;
        }

        $run->forceFill([
            'preview_status' => (clone $items)->where('status', '!=', StudioRunItem::STATUS_RED)->exists() ? 'ready' : 'failed',
            'status' => StudioRun::STATUS_READY,
        ])->save();

        return true;
    }

    /**
     * A plan compile or a classification that stopped reporting for far
     * longer than either takes. Generous, because a busy documents queue can
     * hold either job back for a while before it starts.
     */
    private function closePlan(StudioRun $run): bool
    {
        $limit = now()->subMinutes((int) config('studio.runs.plan_timeout_minutes', 20));
        $closed = false;

        if ($run->plan_status === StudioRun::PLAN_COMPILING && $run->updated_at !== null && $run->updated_at->lt($limit)) {
            $run->forceFill([
                'status' => StudioRun::STATUS_FAILED,
                'plan_status' => StudioRun::PLAN_FAILED,
                'plan_error' => trans('studio.run.compile_failed', [], 'he'),
            ])->save();
            app(StudioAiUsage::class)->refund(StudioAiUsage::runKey($run->id), 'plan_failed');
            $closed = true;
        }

        if ($run->occurrences_status === 'classifying' && $run->updated_at !== null && $run->updated_at->lt($limit)) {
            $run->forceFill(['occurrences_status' => 'failed'])->save();
            $closed = true;
        }

        return $closed;
    }
}
