<?php

namespace App\Http\Resources;

use Illuminate\Http\Resources\Json\JsonResource;

class FormTemplateResource extends JsonResource
{
    /**
     * Transform the resource into an array.
     *
     * @param  \Illuminate\Http\Request  $request
     * @return array|\Illuminate\Contracts\Support\Arrayable|\JsonSerializable
     */
    public function toArray($request)
    {
        if ($request->boolean('summary')) {
            return [
                'id' => $this->id,
                'name' => $this->name,
                'slug' => $this->slug,
                'short_description' => $this->short_description,
                'image_url' => $this->image_url,
                'cover_image_url' => $this->cover_image_url ?? null,
                'publicly_listed' => $this->publicly_listed,
                'industries' => $this->industries ?? [],
                'types' => $this->types ?? [],
                'related_templates' => $this->related_templates ?? [],
                'created_at' => $this->created_at,
                'updated_at' => $this->updated_at,
                'is_new' => $this->created_at?->isAfter(now()->subDays(7)) ?? false,
            ];
        }

        return array_merge(parent::toArray($request), [
            'is_new' => $this->created_at?->isAfter(now()->subDays(7)) ?? false,
        ]);
    }
}
