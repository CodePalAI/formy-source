<?php

namespace App\Jobs\Studio;

use App\Jobs\Concerns\WaitsForStudioEngine;
use App\Jobs\Middleware\AttributesStudioAiUsage;
use App\Jobs\Middleware\StudioEngineGate;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Service\Studio\StudioItemProcessor;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Apply the plan to the run's (up to three) preview documents, one after the
 * other, so a person sees before/after images before anything runs at scale.
 * Outputs stay beside the run; no document version is created.
 */
class PreviewStudioRun implements ShouldQueue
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
        return [new StudioEngineGate(), new AttributesStudioAiUsage()];
    }

    public function handle(StudioItemProcessor $processor): void
    {
        $run = StudioRun::find($this->runId);

        if ($run === null || $run->preview_status !== 'running') {
            return;
        }

        $items = $run->items()->preview()->where('status', StudioRunItem::STATUS_PENDING)->get();
        // One job, one budget, shared by its samples.
        $deadline = StudioItemProcessor::deadline();

        foreach ($items as $item) {
            $item->forceFill(['status' => StudioRunItem::STATUS_PROCESSING, 'started_at' => now()])->save();

            try {
                $processor->process($item, $deadline);
            } catch (Throwable $exception) {
                Log::warning('Studio preview item failed', ['item_id' => $item->id, 'error' => $exception->getMessage()]);
                $item->forceFill([
                    'status' => StudioRunItem::STATUS_RED,
                    'grade' => StudioRunItem::GRADE_RED,
                    'error' => trans('studio.engine.failed', [], 'he'),
                    'qa' => [
                        'grade' => StudioRunItem::GRADE_RED,
                        'reasons_he' => [trans('studio.engine.failed', [], 'he'), trans('studio.qa.original_kept', [], 'he')],
                        'reason_codes' => ['engine_error'],
                        'checks' => [],
                    ],
                    'finished_at' => now(),
                ])->save();
            }
        }

        $run->refresh();
        if ($run->preview_status === 'running') {
            $run->forceFill([
                'preview_status' => 'ready',
                'status' => $run->status === StudioRun::STATUS_PREVIEWING ? StudioRun::STATUS_READY : $run->status,
            ])->save();
        }
    }

    public function failed(Throwable $exception): void
    {
        StudioRun::query()->whereKey($this->runId)->where('preview_status', 'running')->update([
            'preview_status' => 'failed',
            'status' => StudioRun::STATUS_PLANNED,
        ]);
        StudioRunItem::query()->where('run_id', $this->runId)->where('is_preview', true)
            ->whereIn('status', [StudioRunItem::STATUS_PENDING, StudioRunItem::STATUS_PROCESSING])
            ->update([
                'status' => StudioRunItem::STATUS_RED,
                'grade' => StudioRunItem::GRADE_RED,
                'error' => trans('studio.qa.timeout', [], 'he'),
                'qa' => json_encode([
                    'grade' => StudioRunItem::GRADE_RED,
                    'reasons_he' => [trans('studio.qa.timeout', [], 'he'), trans('studio.qa.original_kept', [], 'he')],
                    'reason_codes' => ['timeout'],
                    'checks' => [],
                ], JSON_UNESCAPED_UNICODE),
                'finished_at' => now(),
            ]);
    }
}
