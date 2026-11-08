<?php

namespace App\Http\Resources\Studio;

use App\Models\Studio\StudioDocument;
use App\Service\Studio\StudioStorage;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A library row; the detail endpoint adds `versions`, `text_excerpt` and
 * `runs` around it. See docs/features/document-studio.mdx for the shape.
 *
 * @mixin StudioDocument
 */
class StudioDocumentResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        /** @var StudioDocument $document */
        $document = $this->resource;
        $storage = app(StudioStorage::class);
        $current = $document->relationLoaded('currentVersion') ? $document->currentVersion : null;

        return [
            'id' => $document->id,
            'title' => $document->title,
            'original_filename' => $document->original_filename,
            'folder' => $document->folder,
            'format' => $document->format,
            'language' => $document->language,
            'form_code' => $document->form_code,
            'version_label' => $document->version_label,
            'page_count' => $document->page_count,
            'page_size' => $document->page_size,
            'producer' => $document->producer,
            'tagged' => $document->tagged,
            'status' => $document->inspection_status === StudioDocument::INSPECTION_PENDING ? 'inspecting' : $document->inspection_status,
            'error' => $document->inspection_status === StudioDocument::INSPECTION_FAILED
                ? ($document->inspection_error ?: trans('studio.inspection.failed', [], 'he'))
                : null,
            'health' => (object) $document->publicHealth(),
            'badges' => $document->publicHealthFlags(),
            'thumbnail_url' => $current !== null ? $storage->urlOrNull($current->thumbnail_path, 60) : null,
            'current_version' => $current === null ? null : [
                'id' => $current->id,
                'number' => $current->shownNumber(),
                'format' => $current->format,
                'size' => $current->size,
                'sha256' => $current->sha256,
                'page_count' => $current->page_count,
                'created_at' => optional($current->created_at)->toIso8601String(),
            ],
            'versions_count' => $this->whenCounted('versions'),
            'pending_review' => (bool) ($document->pending_review ?? false),
            'paired_document_id' => $document->paired_document_id,
            'last_change_at' => optional($current?->created_at ?? $document->updated_at)->toIso8601String(),
            'created_at' => optional($document->created_at)->toIso8601String(),
            'updated_at' => optional($document->updated_at)->toIso8601String(),
        ];
    }
}
