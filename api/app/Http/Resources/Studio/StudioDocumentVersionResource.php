<?php

namespace App\Http\Resources\Studio;

use App\Models\Studio\StudioDocumentVersion;
use App\Service\Studio\StudioStorage;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin StudioDocumentVersion
 */
class StudioDocumentVersionResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        /** @var StudioDocumentVersion $version */
        $version = $this->resource;
        $currentId = $version->relationLoaded('document') ? $version->document?->current_version_id : null;

        return [
            'id' => $version->id,
            // As people number them (StudioVersionNumbers): the stored number names the file.
            'number' => $version->shownNumber(),
            // Approved, and later undone with its run.
            'undone' => $version->undone,
            'parent_version_id' => $version->parent_version_id,
            'run_id' => $version->run_id,
            'format' => $version->format,
            'size' => $version->size,
            'sha256' => $version->sha256,
            'page_count' => $version->page_count,
            'thumbnail_url' => app(StudioStorage::class)->urlOrNull($version->thumbnail_path, 60),
            'is_current' => $currentId !== null && $currentId === $version->id,
            'inspected' => $version->isInspected(),
            'created_at' => optional($version->created_at)->toIso8601String(),
            'created_by' => $version->relationLoaded('creator') && $version->creator
                ? ['id' => $version->creator->id, 'name' => $version->creator->name]
                : null,
            'run' => $version->relationLoaded('run') && $version->run
                ? ['id' => $version->run->id, 'instruction' => $version->run->instruction]
                : null,
        ];
    }
}
