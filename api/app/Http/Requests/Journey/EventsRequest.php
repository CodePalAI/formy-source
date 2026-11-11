<?php

namespace App\Http\Requests\Journey;

use Illuminate\Validation\Rule;

class EventsRequest extends JourneyRequest
{
    public function rules(): array
    {
        return [
            'context_token' => ['required', 'string', 'regex:/^[a-f0-9]{64}$/D'],
            'associate' => ['sometimes', 'boolean'],
            'close' => ['sometimes', 'boolean'],
            'events' => ['present', 'array', 'max:50'],
            'events.*' => ['required', 'array:type,id,session_id,tab_id,path,route,form_context,started_at,observed_at,active_ms,ended,replay_status,visit_id,at,action'],
            'events.*.type' => ['required', Rule::in(['visit', 'click'])],
            'events.*.id' => ['required', 'uuid'],
            'events.*.session_id' => ['required_if:events.*.type,visit', 'uuid'],
            'events.*.tab_id' => ['required_if:events.*.type,visit', 'uuid'],
            'events.*.path' => ['required_if:events.*.type,visit', 'string', 'max:160'],
            'events.*.route' => ['required_if:events.*.type,visit', 'string', 'max:100', 'regex:/^[a-z][a-z0-9-]*$/D'],
            'events.*.form_context' => ['sometimes', 'nullable', 'string', 'max:1024'],
            'events.*.started_at' => ['required_if:events.*.type,visit', 'string', 'date', 'regex:/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/D'],
            'events.*.observed_at' => ['required_if:events.*.type,visit', 'string', 'date', 'regex:/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/D'],
            'events.*.active_ms' => ['required_if:events.*.type,visit', 'integer', 'min:0', 'max:86400000'],
            'events.*.ended' => ['required_if:events.*.type,visit', 'boolean'],
            'events.*.replay_status' => ['required_if:events.*.type,visit', Rule::in(['not_recorded', 'recording', 'ready', 'privacy', 'performance', 'disabled', 'incomplete'])],
            'events.*.visit_id' => ['required_if:events.*.type,click', 'uuid'],
            'events.*.at' => ['required_if:events.*.type,click', 'string', 'date', 'regex:/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/D'],
            'events.*.action' => ['required_if:events.*.type,click', Rule::in(['button', 'link', 'control', 'other'])],
        ];
    }
}
