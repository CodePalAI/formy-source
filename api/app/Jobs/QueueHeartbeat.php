<?php

namespace App\Jobs;

use App\Service\Observability\QueueWatchdog;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;

/**
 * The one job whose only purpose is to prove a worker is alive.
 *
 * Dispatched by {@see \App\Console\Commands\QueueWatchdogCommand} from the
 * scheduler — a separate ECS service — so the thing being measured is never the
 * thing doing the measuring. Recording the timestamp on the *worker* side is
 * what makes this an end-to-end check: it only lands if Redis accepted the
 * push, a worker popped it, and the container could execute it.
 *
 * Deliberately trivial and deliberately not retried. A heartbeat that fails is
 * indistinguishable, for our purposes, from one that never ran — the watchdog
 * reports on the absence of a fresh timestamp either way, so burning retries on
 * it would only delay that signal.
 */
class QueueHeartbeat implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    public $tries = 1;

    public function handle(QueueWatchdog $watchdog): void
    {
        $watchdog->recordHeartbeat();
    }
}
