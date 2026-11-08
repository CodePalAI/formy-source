<?php

namespace App\Jobs\Middleware;

use App\Service\Studio\Power\StudioPower;
use Closure;
use Illuminate\Contracts\Queue\Job;
use Illuminate\Queue\MaxAttemptsExceededException;
use Illuminate\Support\Facades\Log;

/**
 * Holds a Studio job until a docs engine answers: wakes Studio and puts the
 * job back for a few seconds, rather than letting it fail on an engine that
 * is asleep or still starting. Only for jobs queued while the power switch
 * managed capacity or an engine started from none was settling (they carry
 * a retry deadline, {@see \App\Jobs\Concerns\WaitsForStudioEngine}); any
 * other job passes straight through. Once nothing is managed or settling,
 * the engine counts as ready and such a job runs at once.
 *
 * Since such a job is no longer limited by its number of tries, the gate
 * counts its own releases: a job tried more often than it was put back here
 * had a worker die under it, and fails now, as it would have with one try.
 * After waiting the longest an engine should take to start, a job runs
 * anyway and meets whatever error the engine gives.
 */
class StudioEngineGate
{
    public function handle(object $command, Closure $next): mixed
    {
        $job = property_exists($command, 'job') ? $command->job : null;
        if (! $job instanceof Job || $job->retryUntil() === null || $job->uuid() === null) {
            return $next($command);
        }

        $power = app(StudioPower::class);
        $uuid = (string) $job->uuid();
        $record = $power->gateRecord($uuid);

        if ($job->attempts() > $record['releases'] + 1) {
            Log::warning('studio.power.gate_worker_died', ['job' => $command::class, 'attempts' => $job->attempts(), 'releases' => $record['releases']]);
            $job->fail(MaxAttemptsExceededException::forJob($job));

            return null;
        }

        if ((method_exists($command, 'batch') && $command->batch()?->cancelled())
            || $power->engineState() === StudioPower::READY) {
            return $next($command);
        }

        $waited = $record['since'] === null ? 0 : now()->getTimestamp() - $record['since'];
        if ($waited >= (int) config('studio_power.gate.max_wait_seconds', 900)) {
            Log::warning('studio.power.gate_gave_up', ['job' => $command::class, 'waited_seconds' => $waited]);

            return $next($command);
        }

        $power->wake('job:' . class_basename($command));
        $power->noteGateRelease($uuid);
        $job->release((int) config('studio_power.gate.release_seconds', 15));

        return null;
    }
}
