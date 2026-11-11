<?php

namespace App\Http\Resources\External;

use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A form as an automation platform's dropdown sees it.
 *
 * `value`/`label` are the pair Make's remote-procedure dropdowns consume
 * verbatim; `id`/`name` are the keys Zapier's published app has always read
 * and cannot be renamed without breaking it. Both shapes describe the same
 * form, which is cheaper than two endpoints that can disagree.
 *
 * @property \App\Models\Forms\Form $resource
 */
class FormResource extends JsonResource
{
    public function toArray($request)
    {
        $label = $this->resource->title . ' (' . $this->resource->slug . ')';

        return [
            'id' => $this->resource->id,
            'name' => $this->resource->title,
            'label' => $label,
            'value' => $this->resource->id,
            'slug' => $this->resource->slug,
            'visibility' => $this->resource->visibility,
            // The form's public address, custom domain included, so a step
            // that found a form can link to it without rebuilding the URL.
            'url' => $this->resource->share_url,
        ];
    }
}
