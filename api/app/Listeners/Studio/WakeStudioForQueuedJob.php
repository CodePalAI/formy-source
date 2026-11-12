<?php

namespace App\Listeners\Studio;

use App\Jobs\Review\RunProposalReview;
use App\Service\Studio\Power\StudioPower;
use Illuminate\Queue\Events\JobQueued;

/**
 * Whatever queues work for a docs engine wakes Studio: any job on the
 * documents queues, and Proposal Review's check, which runs on the default
 * queue. A no-op unless the power switch manages capacity.
 *
 * Runs inside a bulk push's Redis pipeline, so it touches only the cache
 * store (its own Redis connection), never the queue's connection.
 */
class WakeStudioForQueuedJob
{
    public function handle(JobQueued $event): void
    {
        if (! is_object($event->job)) {
            return;
        }

        $queues = array_filter([config('studio.queue', 'documents'), config('studio.priority_queue')]);
        if (! in_array($event->queue, $queues, true) && ! $event->job instanceof RunProposalReview) {
            return;
        }

        app(StudioPower::class)->wakeSoon('queued:' . class_basename($event->job));
    }
}
