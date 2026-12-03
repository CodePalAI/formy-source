<?php

namespace App\Http\Requests\Journey;

class ReplayRequest extends JourneyRequest
{
    public function rules(): array
    {
        return [
            'context_token' => ['required', 'string', 'regex:/^[a-f0-9]{64}$/D'],
            'visit_id' => ['required', 'uuid'],
            'sequence' => ['required', 'integer', 'min:0', 'max:119'],
            'events' => ['required', 'array', 'min:1', 'max:1000'],
            'events.*' => ['required', 'array:type,data,timestamp'],
            'events.*.type' => ['required', 'integer', 'in:2,3,4'],
            'events.*.timestamp' => ['required', 'integer', 'min:0'],
            'events.*.data' => ['required', 'array'],
        ];
    }
}
