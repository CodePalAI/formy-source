<?php

namespace App\Http\Requests\Studio;

use Illuminate\Foundation\Http\FormRequest;

/**
 * "Describe in words": a person's few words about their template, and the
 * quick builder's fields as they are now. Empty words are answered too, with
 * nothing to change.
 */
class StudioTemplateDescribeRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'text' => ['nullable', 'string', 'max:1000'],
            'fields' => ['nullable', 'array'],
        ];
    }

    public function messages(): array
    {
        return [
            'text.max' => trans('studio.template.describe.too_long'),
        ];
    }
}
