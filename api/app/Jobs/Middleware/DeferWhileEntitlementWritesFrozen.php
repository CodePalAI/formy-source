<?php

namespace App\Jobs\Middleware;

use App\Service\Plans\EntitlementWritesFrozen;
use App\Service\Plans\NativeEntitlementFreeze;
use Closure;
use Illuminate\Contracts\Queue\Job;
use Illuminate\Queue\Jobs\SyncJob;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;

/**
 * Puts a job the entitlement write freeze refused back on its queue, to run
 * once the re-seal has lifted the freeze, instead of failing it.
 *
 * Not a plain release(): several of these jobs allow one attempt, and a
 * released job counts the refused try, so it would fail on its next pick-up
 * unrun. A fresh copy is queued instead (attempts start over, the chain moves
 * with it) and the refused one is deleted. A batched job is released, since a
 * copy would leave its batch. Run synchronously, the refusal propagates.
 *
 * The job runs inside the writer fence (NativeEntitlementFreeze::
 * whileWritable()): it is refused up front while the freeze holds, and a
 * freeze taken while it runs waits for it, so it is never still running, Paddle
 * call (a seat count, say) and all, once the freeze is taken.
 */
final class DeferWhileEntitlementWritesFrozen
{
    public const MAX_DELAY_SECONDS = 120;

    public function handle(object $command, Closure $next): mixed
    {
        try {
            return app(NativeEntitlementFreeze::class)->whileWritable(fn () => $next($command));
        } catch (EntitlementWritesFrozen $frozen) {
            $job = $command->job ?? null;
            if (! $job instanceof Job || $job instanceof SyncJob) {
                throw $frozen;
            }
            $delay = min($frozen->retryAfterSeconds(), self::MAX_DELAY_SECONDS) + random_int(0, 15);
            if (($command->batchId ?? null) !== null) {
                $job->release($delay);
            } else {
                $copy = clone $command;
                $copy->job = null;
                Queue::connection($job->getConnectionName())->laterOn($job->getQueue(), $delay, $copy);
                if (property_exists($command, 'chained')) {
                    $command->chained = [];
                }
                $job->delete();
            }
            Log::info('NativeEntitlementJobDeferred', [
                'job' => $command::class,
                'delay' => $delay,
                'frozen_until' => $frozen->until->toIso8601String(),
            ]);

            return null;
        }
    }
}
