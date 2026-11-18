<?php

namespace App\Service\Telemetry;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * Drain shim. Releases before 2026-10-14 queued this job to report usage to
 * the upstream product's telemetry service. Nothing dispatches it any more,
 * and handle() sends nothing: it only lets a job still queued during the
 * rollout finish quietly instead of failing on a missing class.
 *
 * Delete once no release that dispatched it can still be running (after
 * 2026-10-21).
 */
class SendTelemetryJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public $tries = 1;

    public $timeout = 10;

    public function __construct(
        public string $eventName = '',
        public array $properties = []
    ) {
    }

    public function handle(): void
    {
    }
}
