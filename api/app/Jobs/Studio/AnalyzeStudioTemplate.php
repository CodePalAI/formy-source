<?php

namespace App\Jobs\Studio;

use App\Jobs\Concerns\WaitsForStudioEngine;
use App\Jobs\Middleware\StudioEngineGate;
use App\Models\Studio\StudioTemplate;
use App\Service\Studio\StudioTemplateAnalyzer;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Read an uploaded Word template: its pages, its parts and where a form's
 * content goes. Someone is watching the template editor's spinner, so it
 * goes on the priority queue when there is one.
 */
class AnalyzeStudioTemplate implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;
    use WaitsForStudioEngine;

    public $timeout = 290;

    /** The documents worker runs with --tries=1; uploading the file again is one click. */
    public $tries = 1;

    /**
     * @param  string  $sourcePath  the file this analysis reads; a newer upload makes it moot
     */
    public function __construct(public string $templateId, public string $sourcePath)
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

    public function handle(StudioTemplateAnalyzer $analyzer): void
    {
        $template = StudioTemplate::query()->find($this->templateId);

        if ($template !== null) {
            $analyzer->analyze($template, $this->sourcePath);
        }
    }

    public function failed(Throwable $exception): void
    {
        Log::error('Studio template analysis job failed', ['template_id' => $this->templateId, 'error' => $exception->getMessage()]);

        $template = StudioTemplate::query()->find($this->templateId);
        if ($template !== null) {
            app(StudioTemplateAnalyzer::class)->fail($template, $this->sourcePath, trans('studio.template.analyze_failed', [], 'he'));
        }
    }
}
