<?php

namespace App\Http\Controllers\Studio;

use App\Jobs\Studio\ExportStudioDocuments;
use App\Models\Studio\StudioDocument;
use App\Models\Workspace;
use App\Service\Forms\BulkFormJobStatus;
use App\Service\Studio\StudioExporter;
use App\Service\Studio\StudioLibrary;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * A ZIP of library documents (current or original versions) with
 * `report.csv`, built in the background and polled for. Every file goes out
 * in the format it was uploaded in; `formats` is still accepted from older
 * clients, and no longer narrows anything.
 *
 * One ZIP holds up to `studio.exports.max_documents`. A client that sends
 * `split` gets a larger library as numbered parts of that size, each built,
 * polled and downloaded on its own, so the whole library can always be taken
 * out; without it, more than one ZIP holds is refused as before.
 */
class StudioExportController extends StudioController
{
    private const TYPE = 'studio_export';

    public function store(Request $request, Workspace $workspace, StudioLibrary $library): JsonResponse
    {
        $max = max(1, (int) config('studio.exports.max_documents', 2000));
        $cap = $request->boolean('split') ? $max * max(1, (int) config('studio.exports.max_parts', 50)) : $max;
        $data = $request->validate([
            'document_ids' => ['nullable', 'array', 'max:' . $cap],
            'document_ids.*' => ['string', 'uuid'],
            'filter' => ['nullable', 'array'],
            'include' => ['nullable', Rule::in([StudioExporter::INCLUDE_CURRENT, StudioExporter::INCLUDE_ORIGINAL])],
            'formats' => ['nullable', 'array'],
            'formats.*' => [Rule::in(StudioDocument::FORMATS)],
            'split' => ['nullable', 'boolean'],
        ]);

        $query = isset($data['document_ids'])
            ? StudioDocument::forWorkspace($workspace)->whereIn('id', $data['document_ids'])
            : $library->query($workspace, array_intersect_key((array) ($data['filter'] ?? []), array_flip(['search', 'format', 'language', 'health', 'folder'])));

        $ids = (clone $query)->reorder()->orderBy('created_at')->orderBy('id')->limit($cap + 1)->pluck('id')->map(fn ($id) => (string) $id)->all();

        abort_if($ids === [], 422, trans('studio.export.empty'));
        abort_if(count($ids) > $cap, 422, trans('studio.export.too_many', ['count' => $cap]));

        $user = $this->user($request);
        $include = $data['include'] ?? StudioExporter::INCLUDE_CURRENT;
        $chunks = array_chunk($ids, $max);
        $batchId = count($chunks) > 1 ? (string) Str::uuid() : null;

        // Every part is recorded before any is dispatched: a poll for part 2
        // while part 1 is still being queued finds it waiting, not missing.
        $parts = [];
        foreach ($chunks as $index => $chunk) {
            $exportId = (string) Str::uuid();
            $part = $batchId === null ? [] : ['batch_id' => $batchId, 'part' => $index + 1, 'parts' => count($chunks)];
            BulkFormJobStatus::queue($exportId, $workspace->id, $user->id, self::TYPE, count($chunk), $part);
            $parts[$exportId] = [$chunk, $part];
        }

        foreach ($parts as $exportId => [$chunk, $part]) {
            ExportStudioDocuments::dispatch($workspace->id, $exportId, $user->id, $chunk, $include, [], $part);
        }

        $exports = array_map(fn (string $id) => $this->shape(BulkFormJobStatus::get($id) ?? [], $id), array_keys($parts));

        return response()->json([
            'export' => $exports[0],
            'exports' => $exports,
            'batch_id' => $batchId,
            'message' => $batchId === null
                ? trans('studio.export.queued')
                : trans('studio.export.queued_parts', ['parts' => count($exports), 'count' => $max]),
        ], 202);
    }

    public function show(Request $request, Workspace $workspace, string $export): JsonResponse
    {
        abort_unless(Str::isUuid($export), 404, trans('studio.export.not_found'));

        $record = BulkFormJobStatus::getFor($export, $workspace->id, $this->user($request)->id);
        abort_if($record === null || ($record['type'] ?? null) !== self::TYPE, 404, trans('studio.export.not_found'));

        return response()->json(['export' => $this->shape($record, $export)]);
    }

    /**
     * @return array<string, mixed>
     */
    private function shape(array $record, string $id): array
    {
        $status = match ($record['status'] ?? BulkFormJobStatus::STATUS_PENDING) {
            BulkFormJobStatus::STATUS_PROCESSING => 'running',
            BulkFormJobStatus::STATUS_COMPLETED => 'ready',
            BulkFormJobStatus::STATUS_FAILED => 'failed',
            default => 'queued',
        };

        return [
            'id' => $id,
            'status' => $status,
            'progress' => (int) ($record['progress'] ?? 0),
            'document_count' => (int) ($record['total'] ?? 0),
            'written' => isset($record['written']) ? (int) $record['written'] : null,
            // Changed DOC files: converted back to DOC (some with a note on their layout),
            // kept as DOCX because the conversion changed their content, or not converted.
            'converted' => isset($record['converted']) ? (int) $record['converted'] : null,
            'converted_with_note' => isset($record['converted_with_note']) ? (int) $record['converted_with_note'] : null,
            'kept_docx' => isset($record['kept_docx']) ? (int) $record['kept_docx'] : null,
            'conversion_failed' => isset($record['conversion_failed']) ? (int) $record['conversion_failed'] : null,
            'url' => $status === 'ready' ? ($record['file_url'] ?? null) : null,
            'file_name' => $record['file_name'] ?? null,
            'expires_at' => $record['expires_at'] ?? null,
            'error' => $record['error_message'] ?? null,
            // A part of a library too large for one ZIP: which, of how many.
            'batch_id' => $record['batch_id'] ?? null,
            'part' => isset($record['part']) ? (int) $record['part'] : null,
            'parts' => isset($record['parts']) ? (int) $record['parts'] : null,
        ];
    }
}
