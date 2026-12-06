<?php

namespace App\Http\Requests\Studio;

use Illuminate\Foundation\Http\FormRequest;

/**
 * The bands a person confirmed on a page of a file read before: each
 * `{y0, y1}`, fractions of the page's height from its top; at least one
 * (judged in StudioTemplateImports).
 */
class StudioTemplateCropRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'source_id' => ['required', 'string', 'max:64'],
            'page' => ['required', 'integer', 'min:1', 'max:1000'],
            'header' => ['nullable', 'array'],
            'header.y0' => ['required_with:header', 'numeric', 'between:0,1'],
            'header.y1' => ['required_with:header', 'numeric', 'between:0,1'],
            'footer' => ['nullable', 'array'],
            'footer.y0' => ['required_with:footer', 'numeric', 'between:0,1'],
            'footer.y1' => ['required_with:footer', 'numeric', 'between:0,1'],
            // The source's own page number, form code and version date are taken out unless
            // `keep_numbers` (the builder's «השארה כמו שהם»); `remove: false` says the same.
            'keep_numbers' => ['sometimes', 'boolean'],
            'remove' => ['sometimes', 'boolean'],
        ];
    }

    public function messages(): array
    {
        $invalid = trans('studio.template.import.band_invalid');

        return [
            'source_id.*' => trans('studio.template.import.source_not_found'),
            'page.*' => trans('studio.template.import.page_not_found'),
            'header.*' => $invalid,
            'footer.*' => $invalid,
        ];
    }
}
