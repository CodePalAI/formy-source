<?php

namespace App\Http\Resources\External;

use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @property \App\Models\Workspace $resource
 */
class WorkspaceResource extends JsonResource
{
    public function toArray($request)
    {
        return [
            'id' => $this->resource->id,
            'name' => $this->resource->name,
            // See FormResource: the `{label, value}` pair is what a Make
            // dropdown reads directly, without the app definition having to
            // restate the mapping.
            'label' => $this->resource->name,
            'value' => $this->resource->id,
        ];
    }
}
