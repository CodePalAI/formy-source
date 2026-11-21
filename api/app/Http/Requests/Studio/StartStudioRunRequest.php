<?php

namespace App\Http\Requests\Studio;

use Illuminate\Foundation\Http\FormRequest;

class StartStudioRunRequest extends FormRequest
{
    use StudioValidationNames;

    public function rules(): array
    {
        return [
            'notify_email' => ['nullable', 'boolean'],
            'auto_approve_green' => ['nullable', 'boolean'],
            // The hash of the plan the person reviewed; a different current
            // hash means it changed underneath them.
            'plan_hash' => ['nullable', 'string', 'size:64'],
            'answers' => ['nullable', 'array', 'max:10'],
        ];
    }
}
