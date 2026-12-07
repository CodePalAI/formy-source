<?php

namespace App\Http\Requests\Studio;

use Illuminate\Foundation\Http\FormRequest;

class PreviewStudioRunRequest extends FormRequest
{
    use StudioValidationNames;

    public function rules(): array
    {
        return [
            'document_ids' => ['nullable', 'array'],
            'document_ids.*' => ['string', 'uuid'],
        ];
    }

    /** @return list<string> */
    public function documentIds(): array
    {
        return array_values(array_map('strval', (array) $this->input('document_ids', [])));
    }
}
