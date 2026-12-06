<?php

namespace App\Http\Resources;

/**
 * Trash-surface variant of {@see FormListResource}.
 *
 * Adds the soft-delete timestamp (`deleted_at`) plus a couple of derived
 * temporal fields the `/trash` dashboard renders ("deleted X days ago").
 * Kept as a dedicated resource so the shared forms-list payload (active
 * forms) is not bloated with a perpetually-null `deleted_at`.
 */
class TrashedFormListResource extends FormListResource
{
    /**
     * Transform the resource into an array.
     *
     * @param  \Illuminate\Http\Request  $request
     * @return array
     */
    public function toArray($request)
    {
        $deletedAt = $this->deleted_at;

        return array_merge(parent::toArray($request), [
            'deleted_at' => $deletedAt?->toIso8601String(),
            'deleted_at_human' => $deletedAt?->diffForHumans(),
            'days_in_trash' => $deletedAt ? (int) $deletedAt->copy()->startOfDay()->diffInDays(now()->startOfDay()) : null,
        ]);
    }
}
