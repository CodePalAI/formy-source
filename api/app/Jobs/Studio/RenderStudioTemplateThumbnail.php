<?php

namespace App\Jobs\Studio;

use App\Jobs\Concerns\WaitsForStudioEngine;
use App\Jobs\Middleware\StudioEngineGate;
use App\Models\Studio\StudioTemplate;
use App\Service\Studio\StudioTemplates;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * A picture for a template that has none (the neutral one, a seeded one):
 * a sample form drawn in it, its first page kept. Best effort.
 */
class RenderStudioTemplateThumbnail implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;
    use WaitsForStudioEngine;

    public $timeout = 120;

    public $tries = 1;

    public function __construct(public string $templateId)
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

    public function handle(StudioTemplates $templates): void
    {
        $template = StudioTemplate::query()->find($this->templateId);

        if ($template !== null && $template->thumbnail_path === null && ! $template->isWord()) {
            $templates->refreshThumbnail($template);
        }
    }
}
