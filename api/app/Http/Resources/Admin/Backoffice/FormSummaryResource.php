<?php

namespace App\Http\Resources\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\FormController;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Carbon;

/**
 * Backoffice form row. Soft-deleted rows are intentionally included so
 * operators can find and recover trashed forms from the same list view.
 *
 * `views_count` / `submissions_count` are read off the aggregates the list
 * query selects (`total_views_count`, `submissions_count`). The model's
 * accessors short-circuit on those attributes, so no row triggers the
 * three-table fallback or its 15-minute cache.
 */
class FormSummaryResource extends JsonResource
{
    public function toArray($request): array
    {
        $submissions = (int) ($this->submissions_count ?? 0);
        $limit = $this->max_submissions_count ? (int) $this->max_submissions_count : null;
        $closesAt = $this->closes_at;
        $closedByDate = $closesAt !== null && Carbon::now()->gt(Carbon::parse($closesAt));

        return [
            'id' => $this->id,
            'definition_revision' => $this->definition_revision,
            'etag' => $this->definitionEtag(),
            'slug' => $this->slug,
            'title' => $this->title,
            'visibility' => $this->visibility,
            'workspace_id' => $this->workspace_id,
            'creator_id' => $this->creator_id,
            'deleted_at' => optional($this->deleted_at)?->toIso8601String(),
            'created_at' => optional($this->created_at)?->toIso8601String(),
            'updated_at' => optional($this->updated_at)?->toIso8601String(),
            'views_count' => (int) ($this->views_count ?? 0),
            'submissions_count' => $submissions,
            'closes_at' => $closesAt,
            'max_submissions_count' => $limit,
            // What the form is *actually* doing right now, which a public
            // form past its closing date or over its quota is not.
            'effective_state' => FormController::effectiveState(
                deleted: $this->deleted_at !== null,
                visibility: (string) $this->visibility,
                closedByDate: $closedByDate,
                limitReached: $limit !== null && $submissions >= $limit,
            ),
            'workspace' => $this->when(
                $this->relationLoaded('workspace') && $this->workspace,
                fn () => [
                    'id' => $this->workspace->id,
                    'name' => $this->workspace->name,
                ],
            ),
            'creator' => $this->when(
                $this->relationLoaded('creator') && $this->creator,
                fn () => [
                    'id' => $this->creator->id,
                    'name' => $this->creator->name,
                    'email' => $this->creator->email,
                ],
            ),
        ];
    }
}
