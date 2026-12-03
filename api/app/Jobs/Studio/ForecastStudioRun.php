<?php

namespace App\Jobs\Studio;

use App\Jobs\Concerns\WaitsForStudioEngine;
use App\Jobs\Middleware\AttributesStudioAiUsage;
use App\Jobs\Middleware\StudioEngineGate;
use App\Models\Studio\StudioRun;
use App\Service\Studio\StudioForecaster;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;

/** The engine's dry run of a plan on a sample of its forms; see StudioForecaster. */
class ForecastStudioRun implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use WaitsForStudioEngine;

    public int $tries = 1;

    public int $timeout = 150;

    public function __construct(public string $runId, public string $planHash, public string $token)
    {
        $this->onQueue(config('studio.priority_queue') ?: config('studio.queue', 'documents'));
    }

    /**
     * @return list<object>
     */
    public function middleware(): array
    {
        return [new StudioEngineGate(), new AttributesStudioAiUsage()];
    }

    public function handle(StudioForecaster $forecaster): void
    {
        $run = StudioRun::find($this->runId);

        if ($run !== null) {
            $forecaster->forecast($run, $this->planHash, $this->token);
        }
    }
}
