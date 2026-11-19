<?php

namespace App\Jobs\Studio;

use App\Jobs\Concerns\WaitsForStudioEngine;
use App\Jobs\Middleware\StudioEngineGate;
use App\Models\Studio\StudioDocumentVersion;
use App\Service\Studio\Engine\DocsEngineException;
use App\Service\Studio\StudioInspector;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Ask the engine what one stored version is: metadata, health, a text
 * excerpt and a thumbnail. Runs for every upload and for every version a
 * run creates, so the library's health reflects the file that is current.
 */
class InspectStudioDocument implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;
    use WaitsForStudioEngine;

    public $timeout = 180;

    /** The documents worker runs with --tries=1; a failure is recorded, and re-inspecting is one click. */
    public $tries = 1;

    public function __construct(public string $versionId)
    {
        $this->onQueue(config('studio.queue', 'documents'));
    }

    /**
     * @return list<object>
     */
    public function middleware(): array
    {
        return [new StudioEngineGate()];
    }

    public function handle(StudioInspector $inspector): void
    {
        $version = StudioDocumentVersion::with('document')->find($this->versionId);

        if ($version === null || $version->document === null || $version->document->trashed()) {
            return;
        }

        try {
            $inspector->inspect($version);
        } catch (DocsEngineException $exception) {
            $this->recordFailure($inspector, $version, $exception->userMessage());
        }
    }

    public function failed(Throwable $exception): void
    {
        Log::error('Studio inspection failed', [
            'version_id' => $this->versionId,
            'error' => $exception->getMessage(),
        ]);

        $version = StudioDocumentVersion::with('document')->find($this->versionId);

        if ($version !== null) {
            $this->recordFailure(app(StudioInspector::class), $version, trans('studio.inspection.failed', [], 'he'));
        }
    }

    private function recordFailure(StudioInspector $inspector, StudioDocumentVersion $version, string $message): void
    {
        $document = $version->document;

        // Only the current version speaks for the document; a failed check of
        // a run's output leaves the library entry as it was.
        if ($document !== null && $document->current_version_id === $version->id) {
            $inspector->markFailed($document, $message);
        }
    }
}
