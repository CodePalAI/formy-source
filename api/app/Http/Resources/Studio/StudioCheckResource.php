<?php

namespace App\Http\Resources\Studio;

use App\Models\Studio\StudioCheck;
use App\Service\Studio\StudioChecks;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A library check with its count. Built from `['check' => StudioCheck,
 * 'count' => int, 'total' => int]`.
 */
class StudioCheckResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        /** @var StudioCheck $check */
        $check = $this->resource['check'];

        return [
            'id' => $check->publicId(),
            'label_he' => $check->label_he,
            'description_he' => StudioChecks::description($check),
            // Pinned from an answer: the question as the person asked it.
            'question_he' => $this->resource['question_he'] ?? null,
            'kind' => $check->kind,
            'params' => (object) ($check->params ?? []),
            'count' => $this->resource['count'] ?? null,
            'total' => $this->resource['total'] ?? null,
            'default' => (bool) $check->is_default,
            'removable' => true,
        ];
    }
}
