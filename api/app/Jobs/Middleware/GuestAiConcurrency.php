<?php

namespace App\Jobs\Middleware;

use Closure;
use Illuminate\Support\Facades\Cache;

/**
 * At most `formy.guest_ai.concurrency` guest conversions run at once.
 *
 * Guest jobs already wait for every author's work to be picked up first; this
 * stops a burst of them from then occupying every worker. A job that finds no
 * free slot goes back to the queue for a few seconds instead of waiting on a
 * worker - the waiting is the queue's to do.
 */
final class GuestAiConcurrency
{
    public const RELEASE_SECONDS = 15;

    public function handle(object $job, Closure $next): mixed
    {
        $slots = max(1, (int) config('formy.guest_ai.concurrency', 1));
        // A slot outlives the job's own timeout, so a worker killed mid-job
        // frees it by expiry rather than holding it forever.
        $seconds = (int) (property_exists($job, 'timeout') && is_numeric($job->timeout) ? $job->timeout : 300) + 60;

        for ($slot = 1; $slot <= $slots; $slot++) {
            $lock = Cache::lock("guest-ai:slot:{$slot}", $seconds);

            if ($lock->get()) {
                try {
                    return $next($job);
                } finally {
                    $lock->release();
                }
            }
        }

        if (method_exists($job, 'release')) {
            $job->release(self::RELEASE_SECONDS);
        }

        return null;
    }
}
