<?php

namespace App\Console\Commands;

use App\Exceptions\PlanLimitException;
use App\Models\BulkSend;
use App\Services\BulkSend\BulkSendService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

/**
 * Release the batches whose scheduled moment has arrived.
 *
 * This is the half of scheduled send that makes the promise real: without it a
 * batch parked for Sunday morning sits in `scheduled` forever. It runs every
 * minute, because a feature sold as "send it at 09:00" that fires at 09:14 is
 * not the feature.
 *
 * Every failure mode here has the same shape — one batch must never be able to
 * stop the others going out — so each is caught per batch and recorded on that
 * batch's own row.
 */
class ReleaseScheduledBulkSends extends Command
{
    protected $signature = 'formy:release-scheduled-bulk-sends';

    protected $description = 'Send bulk-send batches whose scheduled time has arrived';

    public function handle(): int
    {
        $released = 0;
        $failed = 0;

        // Read the ids first and re-fetch each row inside the loop. Streaming
        // the models directly would hand `dispatch()` rows read before the
        // batch ahead of them changed the world — a plan that ran out of quota
        // two batches ago, most importantly.
        $due = BulkSend::query()
            ->dueForRelease()
            ->limit((int) config('bulk_send.release_batch_limit', 200))
            ->pluck('id');

        foreach ($due as $id) {
            $bulk = BulkSend::find($id);

            // Cancelled, deleted or already picked up by an overlapping run.
            if (! $bulk instanceof BulkSend || ! $bulk->isScheduled()) {
                continue;
            }

            try {
                BulkSendService::make()->releaseScheduled($bulk);
                $released++;
            } catch (PlanLimitException $e) {
                // The plan that could afford this batch when it was scheduled
                // cannot afford it now. That is a legitimate outcome, not an
                // error: the owner is told why on the batch itself, and the
                // documents stay unsent rather than half-sent.
                $failed++;
                $this->markFailed($bulk, 'plan_limit', $e->getMessage());
            } catch (\Throwable $e) {
                $failed++;
                $this->markFailed($bulk, 'release_failed', $e->getMessage());

                Log::error('bulk_send.release_failed', [
                    'bulk_send_id' => $bulk->id,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        $this->info("scheduled bulk sends: {$released} released, {$failed} failed");

        return self::SUCCESS;
    }

    /**
     * Park the batch as failed with a reason the owner can act on.
     *
     * Written with `forceFill` and a fresh instance so a partially-mutated
     * model from the failed dispatch cannot write half of its state back.
     */
    private function markFailed(BulkSend $bulk, string $reason, string $message): void
    {
        BulkSend::whereKey($bulk->id)
            ->where('status', BulkSend::STATUS_SCHEDULED)
            ->update([
                'status' => BulkSend::STATUS_FAILED,
                'failure_reason' => $reason,
                'finished_at' => now(),
                'updated_at' => now(),
            ]);

        Log::info('bulk_send.release_rejected', [
            'bulk_send_id' => $bulk->id,
            'reason' => $reason,
            'message' => mb_substr($message, 0, 200),
        ]);
    }
}
