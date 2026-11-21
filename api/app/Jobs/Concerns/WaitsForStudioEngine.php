<?php

namespace App\Jobs\Concerns;

use App\Service\Studio\Power\StudioPower;
use DateTimeInterface;

/**
 * A Studio job that needs a docs engine, under the power switch.
 *
 * When the switch manages capacity at the moment the job is queued, or an
 * engine started from none is still settling, the job may be put back to
 * wait while an engine starts ({@see \App\Jobs\Middleware\StudioEngineGate})
 * for up to a day, instead of having one try. Its first exception or timeout
 * still fails it, as one try did, and a job whose worker died is failed by
 * the gate when it comes round again. In steady `fixed` nothing changes: no
 * deadline is set, and the job keeps its one try.
 */
trait WaitsForStudioEngine
{
    /** One exception or timeout fails the job, however often it waited for an engine. */
    public $maxExceptions = 1;

    public function retryUntil(): ?DateTimeInterface
    {
        return app(StudioPower::class)->jobRetryUntil();
    }
}
