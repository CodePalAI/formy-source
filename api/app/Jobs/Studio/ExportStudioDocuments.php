<?php

namespace App\Jobs\Studio;

use App\Jobs\Concerns\WaitsForStudioEngine;
use App\Jobs\Middleware\StudioEngineGate;
use App\Models\User;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Studio\StudioAudit;
use App\Service\Studio\StudioExporter;
use App\Service\Studio\StudioStorage;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Build a ZIP of library documents and `report.csv`, store it privately and
 * record a short-lived link for the client to poll for.
 */
class ExportStudioDocuments implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;
    use WaitsForStudioEngine;

    public $timeout = 290;

    public $tries = 1;

    /**
     * Which part of a library too large for one ZIP this is:
     * `{batch_id, part, parts}`, or empty for a whole export. A plain property
     * with a default, so a job queued before it existed still reads as empty.
     *
     * @var array{batch_id?: string, part?: int, parts?: int}
     */
    public array $part = [];

    /**
     * @param  list<string>  $documentIds
     * @param  list<string>  $formats  no longer read (every file goes out as it came in); kept for jobs queued before
     * @param  array{batch_id?: string, part?: int, parts?: int}  $part
     */
    public function __construct(
        public int $workspaceId,
        public string $exportId,
        public int $userId,
        public array $documentIds,
        public string $include,
        public array $formats,
        array $part = [],
    ) {
        $this->part = $part;
        $this->onQueue(config('studio.priority_queue') ?: config('studio.queue', 'documents'));
    }

    /**
     * @return list<object>
     */
    public function middleware(): array
    {
        return [new StudioEngineGate()];
    }

    public function handle(StudioExporter $exporter, StudioStorage $storage): void
    {
        $total = count($this->documentIds);
        BulkFormJobStatus::progress($this->exportId, 0, $total);

        $result = $exporter->build(
            $this->workspaceId,
            $this->exportId,
            $this->documentIds,
            $this->include,
            $this->formats,
            fn (int $processed, int $all) => BulkFormJobStatus::progress($this->exportId, $processed, $all),
        );

        $minutes = (int) config('studio.exports.link_ttl_minutes', 360);
        $fileName = 'studio-' . now((string) config('studio.timezone', 'Asia/Jerusalem'))->format('Y-m-d')
            . (isset($this->part['part'], $this->part['parts']) ? sprintf('-part-%d-of-%d', $this->part['part'], $this->part['parts']) : '')
            . '.zip';
        $link = $storage->temporaryUrl($result['path'], $fileName, $minutes);

        BulkFormJobStatus::complete($this->exportId, [
            'processed' => $total,
            'total' => $total,
            'written' => $result['written'],
            'missing' => $result['missing'],
            'converted' => $result['converted'] ?? 0,
            'converted_with_note' => $result['converted_with_note'] ?? 0,
            'kept_docx' => $result['kept_docx'] ?? 0,
            'conversion_failed' => $result['conversion_failed'] ?? 0,
            'file_path' => $result['path'],
            'file_name' => $fileName,
            'file_url' => $link['url'],
            'expires_at' => $link['expires_at'],
        ], now()->addMinutes($minutes));

        StudioAudit::record(StudioAudit::EXPORTED, $this->workspaceId, User::find($this->userId), null, [
            'export_id' => $this->exportId,
            'documents' => $total,
            'written' => $result['written'],
            'converted' => $result['converted'] ?? 0,
            'converted_with_note' => $result['converted_with_note'] ?? 0,
            'kept_docx' => $result['kept_docx'] ?? 0,
            'conversion_failed' => $result['conversion_failed'] ?? 0,
            'include' => $this->include,
        ] + array_intersect_key($this->part, array_flip(['batch_id', 'part', 'parts'])));
    }

    public function failed(Throwable $exception): void
    {
        Log::error('Studio export failed', ['export_id' => $this->exportId, 'error' => $exception->getMessage()]);
        BulkFormJobStatus::fail($this->exportId, trans('studio.export.failed', [], 'he'));
    }
}
