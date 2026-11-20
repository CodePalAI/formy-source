<?php

namespace App\Http\Resources;

use Illuminate\Http\Resources\Json\JsonResource;

/**
 * The one-line health summary the integrations list needs: did the last run
 * deliver, do nothing, or fail — and when. Deliberately narrow: the full
 * payload of a run stays behind the events modal, because it can contain
 * respondent data and error bodies that do not belong in a list.
 *
 * @property \App\Models\Integration\FormIntegrationsEvent $resource
 */
class FormIntegrationLastEventResource extends JsonResource
{
    public static $wrap = null;

    public function toArray($request): array
    {
        return [
            'status' => $this->resource->status,
            'reason' => $this->resource->data->reason ?? null,
            'created_at' => optional($this->resource->created_at)->toIso8601String(),
        ];
    }
}
