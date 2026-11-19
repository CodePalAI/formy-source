<?php

namespace App\Jobs\Studio;

use App\Jobs\Concerns\WaitsForStudioEngine;
use App\Jobs\Middleware\AttributesStudioAiUsage;
use App\Jobs\Middleware\StudioEngineGate;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Service\Studio\StudioItemProcessor;
use App\Service\Studio\StudioRunService;
use Illuminate\Bus\Batchable;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * One document of a run. Part of the run's batch (`allowFailures`), so one
 * document that cannot be processed is graded red and the rest carry on.
 *
 * The item is claimed with a conditional update before any work starts, so a
 * job delivered twice — or one that starts after the run was cancelled —
 * finds nothing to do.
 */
class ApplyStudioRunItem implements ShouldQueue
{
    use Batchable;
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;
    use WaitsForStudioEngine;

    public $timeout = 290;

    /** The worker runs with --tries=1; a retry would only repeat a graded result. */
    public $tries = 1;

    public function __construct(public string $itemId)
    {
        $this->onQueue(config('studio.queue', 'documents'));
    }

    /**
     * @return list<object>
     */
    public function middleware(): array
    {
        return [new StudioEngineGate(), new AttributesStudioAiUsage()];
    }

    public function handle(StudioItemProcessor $processor, StudioRunService $runs): void
    {
        if ($this->batch()?->cancelled()) {
            return;
        }

        $claimed = StudioRunItem::query()
            ->whereKey($this->itemId)
            ->where('status', StudioRunItem::STATUS_PENDING)
            ->update(['status' => StudioRunItem::STATUS_PROCESSING, 'started_at' => now(), 'updated_at' => now()]);

        if ($claimed === 0) {
            return;
        }

        $item = StudioRunItem::with(['run', 'document', 'baseVersion'])->find($this->itemId);

        try {
            $processor->process($item);
        } catch (Throwable $exception) {
            Log::warning('Studio run item failed', ['item_id' => $this->itemId, 'error' => $exception->getMessage()]);
            $this->markFailed(trans('studio.engine.failed', [], 'he'), 'engine_error');
        }

        if (($run = StudioRun::find($item->run_id)) !== null) {
            $runs->refreshCounts($run);
        }
    }

    public function failed(Throwable $exception): void
    {
        Log::error('Studio run item job failed', ['item_id' => $this->itemId, 'error' => $exception->getMessage()]);
        $this->markFailed(trans('studio.qa.timeout', [], 'he'), 'timeout');
    }

    private function markFailed(string $message, string $code): void
    {
        StudioRunItem::query()
            ->whereKey($this->itemId)
            ->whereIn('status', [StudioRunItem::STATUS_PENDING, StudioRunItem::STATUS_PROCESSING])
            ->update([
                'status' => StudioRunItem::STATUS_RED,
                'grade' => StudioRunItem::GRADE_RED,
                'error' => $message,
                'qa' => json_encode([
                    'grade' => StudioRunItem::GRADE_RED,
                    'reasons_he' => [$message, trans('studio.qa.original_kept', [], 'he')],
                    'reason_codes' => [$code],
                    'checks' => [],
                ], JSON_UNESCAPED_UNICODE),
                'finished_at' => now(),
                'updated_at' => now(),
            ]);
    }
}
