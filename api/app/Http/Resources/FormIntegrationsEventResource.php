<?php

namespace App\Http\Resources;

use Illuminate\Http\Resources\Json\JsonResource;

class FormIntegrationsEventResource extends JsonResource
{
    /**
     * Transform the resource into an array.
     *
     * @param  \Illuminate\Http\Request  $request
     * @return array|\Illuminate\Contracts\Support\Arrayable|\JsonSerializable
     */
    public function toArray($request)
    {
        $data = (array) ($this->data ?? []);

        if ($this->status === \App\Models\Integration\FormIntegrationsEvent::STATUS_ERROR
            && $this->integration?->integration_id !== 'sms') {
            $data = array_filter([
                'message' => trans('messages.integration.delivery_failed'),
                'reason' => $data['reason'] ?? null,
                'status' => isset($data['status']) ? (int) $data['status'] : null,
            ], fn ($value) => $value !== null);
        }

        return [
            'id' => $this->id,
            'date' => date('Y-m-d H:i', strtotime($this->created_at)),
            'created_at' => $this->created_at?->toISOString(),
            'status' => $this->status,
            'data' => $data,
        ];
    }
}
