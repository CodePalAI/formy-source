<?php

namespace App\Jobs\Studio;

use App\Jobs\Concerns\WaitsForStudioEngine;
use App\Jobs\Middleware\StudioEngineGate;
use App\Models\Studio\StudioRun;
use App\Service\Studio\StudioAiUsage;
use App\Service\Studio\StudioPlanCompiler;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Str;
use Throwable;

/**
 * Compile a run's request into its plan: concordance of the selection, then
 * the model, then code. See {@see StudioPlanCompiler}.
 */
class CompileStudioPlan implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;
    use WaitsForStudioEngine;

    public $timeout = 290;

    public $tries = 1;

    public function __construct(public string $runId)
    {
        $this->onQueue(config('studio.priority_queue') ?: config('studio.queue', 'documents'));
    }

    /**
     * @return list<object>
     */
    public function middleware(): array
    {
        return [new StudioEngineGate()];
    }

    public function handle(StudioPlanCompiler $compiler): void
    {
        $run = StudioRun::find($this->runId);

        if ($run === null || $run->plan_status === StudioRun::PLAN_READY) {
            return;
        }

        StudioAiUsage::within($run->created_by, $run->workspace_id, fn () => $compiler->compile($run));
    }

    public function failed(Throwable $exception): void
    {
        $closed = StudioRun::query()->whereKey($this->runId)
            ->where('plan_status', '!=', StudioRun::PLAN_READY)
            ->update([
                'status' => StudioRun::STATUS_FAILED,
                'plan_status' => StudioRun::PLAN_FAILED,
                'plan_error' => Str::limit(trans('studio.run.compile_failed', [], 'he'), 990, ''),
            ]);

        if ($closed > 0) {
            app(StudioAiUsage::class)->refund(StudioAiUsage::runKey($this->runId), 'plan_failed');
        }
    }
}
