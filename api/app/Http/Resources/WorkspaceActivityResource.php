<?php

namespace App\Http\Resources;

use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A single dashboard activity entry: a completed submission, reduced to the
 * metadata needed to render the feed (which form, when). Intentionally exposes
 * NO submission answer data — only the owner-visible "a response came in" fact.
 */
class WorkspaceActivityResource extends JsonResource
{
    public function toArray($request)
    {
        return [
            'id' => $this->id,
            'type' => 'submission',
            'form_id' => $this->form_id,
            'form_title' => $this->form?->title,
            'form_slug' => $this->form?->slug,
            'created_at' => $this->created_at?->toIso8601String(),
            'created_human' => $this->created_at?->diffForHumans(),
        ];
    }
}
