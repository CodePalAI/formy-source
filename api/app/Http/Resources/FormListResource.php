<?php

namespace App\Http\Resources;

use App\Service\Plans\SignedAllowance;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Http\Resources\MissingValue;

/**
 * Lightweight resource for form list endpoints.
 * Excludes heavy fields like `properties` and `removed_properties` to reduce response size.
 */
class FormListResource extends JsonResource
{
    /**
     * Transform the resource into an array.
     *
     * @param  \Illuminate\Http\Request  $request
     * @return array
     */
    public function toArray($request)
    {
        return [
            'id' => $this->id,
            'definition_revision' => $this->definition_revision,
            'etag' => $this->resource->definitionEtag(),
            'slug' => $this->slug,
            'title' => $this->title,
            'visibility' => $this->visibility,
            'tags' => $this->tags,
            'views_count' => $this->views_count,
            'submissions_count' => $this->submissions_count,
            // Dashboard organisation + at-a-glance trend.
            'pinned_at' => $this->pinned_at?->toIso8601String(),
            'folder_id' => $this->folder_id,
            // 7-day completed-submission series (oldest → newest) used to draw
            // the per-card sparkline. Attached by the dashboard list controller;
            // null when the resource is rendered outside that context (e.g. the
            // rename/visibility single-form responses).
            'trend' => $this->whenNotNull($this->trend ?? null),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
            'published_at' => $this->published_at?->toIso8601String(),
            'last_edited_human' => $this->updated_at?->diffForHumans(),
            'is_single_step' => (bool) $this->is_single_step,
            'closes_at' => $this->closes_at,
            'is_closed' => $this->is_closed,
            'max_submissions_count' => $this->max_submissions_count,
            'max_number_of_submissions_reached' => $this->max_number_of_submissions_reached,
            'is_pro' => $this->workspace->is_pro ?? false,
            'plan_tier' => $this->workspace?->plan_tier,
            'workspace_id' => $this->workspace_id,
            'share_url' => $this->share_url,
            // Lets a card say "signing paused" when the account's signed
            // documents run out, which only matters for these forms.
            'collects_signatures' => $this->collectsSignatures(),
        ];
    }

    /**
     * From the list query's `collects_signatures` alias when present
     * (`Form::scopeWithCollectsSignatures`), otherwise from the definition when
     * this response loaded it. Omitted when neither was read, rather than
     * guessing `false` for a list that never looked.
     */
    private function collectsSignatures(): bool|MissingValue
    {
        $attributes = $this->resource->getAttributes();

        if (array_key_exists('collects_signatures', $attributes)) {
            return (bool) $attributes['collects_signatures'];
        }

        if (array_key_exists('properties', $attributes) && array_key_exists('signing_flow_enabled', $attributes)) {
            return SignedAllowance::collectsSignatures($this->resource);
        }

        return new MissingValue();
    }

    public function withResponse($request, $response): void
    {
        $response->headers->set('ETag', $this->resource->definitionEtag());
    }
}
