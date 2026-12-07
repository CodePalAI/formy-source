<?php

namespace App\Http\Resources\Studio;

use App\Models\Studio\StudioRunItem;
use App\Service\Studio\StudioEngineText;
use App\Service\Studio\StudioStorage;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One document's result in a run or its preview. `pages` carry the
 * before/after crops and the edit boxes as fractions of each image; they are
 * left out of progress polling (`withoutPages()`).
 *
 * @mixin StudioRunItem
 */
class StudioRunItemResource extends JsonResource
{
    private bool $pages = true;

    public function withoutPages(): static
    {
        $this->pages = false;

        return $this;
    }

    public function toArray(Request $request): array
    {
        /** @var StudioRunItem $item */
        $item = $this->resource;
        $storage = app(StudioStorage::class);
        $document = $item->relationLoaded('document') ? $item->document : null;
        $thumbnail = $document?->relationLoaded('currentVersion') ? $document->currentVersion?->thumbnail_path : null;
        $qa = (array) ($item->qa ?? []);

        $data = [
            'id' => $item->id,
            'document_id' => $item->document_id,
            'document' => $document === null ? null : [
                'id' => $document->id,
                'title' => $document->title,
                'form_code' => $document->form_code,
                'format' => $document->format,
                'original_filename' => $document->original_filename,
                'thumbnail_url' => $storage->urlOrNull($thumbnail, 60),
            ],
            'is_preview' => (bool) $item->is_preview,
            'status' => $item->status,
            'grade' => $item->grade,
            // Older items kept the engine's own wording; said as any library is told it.
            'qa' => StudioEngineText::qa([
                'grade' => $qa['grade'] ?? $item->grade,
                'reasons_he' => array_values((array) ($qa['reasons_he'] ?? [])),
                'reason_codes' => array_values((array) ($qa['reason_codes'] ?? [])),
                'notes_he' => array_values((array) ($qa['notes_he'] ?? [])),
                'checks' => array_values((array) ($qa['checks'] ?? [])),
                'engine_version' => $qa['engine_version'] ?? null,
            ]),
            'changes' => array_values(array_map(static fn (array $change) => [
                'rule_id' => $change['rule_id'] ?? null,
                'page' => $change['page'] ?? null,
                // A logo change is one line, never the engine's names for the pictures.
                ...StudioEngineText::change($change),
                'context_class' => $change['context_class'] ?? null,
                // A new line in a Word file: where it went, said only as far as it is true.
                'placement' => $change['placement'] ?? null,
                'not_on' => $change['not_on'] ?? null,
                'placement_he' => StudioEngineText::placement($change),
            ], array_filter((array) ($item->changes ?? []), 'is_array'))),
            'kept_for_review' => count(array_filter((array) ($item->decisions ?? []), static fn ($decision) => is_array($decision)
                && ($decision['needs_review'] ?? false) && ($decision['decision'] ?? null) === 'keep')),
            'base_version_id' => $item->base_version_id,
            'result_version_id' => $item->result_version_id,
            'error' => $item->error,
            'started_at' => optional($item->started_at)->toIso8601String(),
            'finished_at' => optional($item->finished_at)->toIso8601String(),
            'updated_at' => optional($item->updated_at)->toIso8601String(),
        ];

        if ($this->pages) {
            $data['pages'] = array_values(array_map(static fn (array $page) => [
                'page' => $page['page'] ?? 1,
                'before_url' => $storage->urlOrNull($page['before'] ?? null, 60),
                'after_url' => $storage->urlOrNull($page['after'] ?? null, 60),
                'width' => $page['width'] ?? null,
                'height' => $page['height'] ?? null,
                'boxes' => array_values((array) ($page['boxes'] ?? [])),
            ], array_filter((array) ($item->preview_paths ?? []), 'is_array')));
        }

        return $data;
    }
}
