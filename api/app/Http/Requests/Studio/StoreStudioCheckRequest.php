<?php

namespace App\Http\Requests\Studio;

use App\Models\Studio\StudioCheck;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Pin a chat question as a check (`message_id`), or define one directly.
 */
class StoreStudioCheckRequest extends FormRequest
{
    use StudioValidationNames;

    public function rules(): array
    {
        return [
            'message_id' => ['nullable', 'required_without:kind', 'string', 'uuid'],
            'kind' => ['nullable', 'required_without:message_id', Rule::in(StudioCheck::KINDS)],
            'params' => ['nullable', 'array'],
            'label_he' => ['nullable', 'required_with:kind', 'string', 'max:200'],
            'description_he' => ['nullable', 'string', 'max:500'],
        ];
    }
}
