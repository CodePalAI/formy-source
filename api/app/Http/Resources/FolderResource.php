<?php

namespace App\Http\Resources;

use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Dashboard folder resource. `forms_count` is included whenever the folder was
 * loaded with `withCount('forms')`.
 */
class FolderResource extends JsonResource
{
    public function toArray($request)
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'color' => $this->color,
            'position' => (int) $this->position,
            'forms_count' => $this->whenNotNull(
                isset($this->forms_count) ? (int) $this->forms_count : null
            ),
        ];
    }
}
