<?php

namespace App\Http\Requests\Studio;

use App\Service\Studio\StudioTemplates;
use Illuminate\Foundation\Http\FormRequest;

/**
 * A logo for a quick template: PNG or JPG (read from its bytes in
 * `StudioTemplates`), up to 2 MB.
 */
class StudioTemplateAssetRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'file' => ['required', 'file', 'max:' . StudioTemplates::MAX_LOGO_KILOBYTES],
        ];
    }

    public function messages(): array
    {
        return [
            'file.required' => trans('studio.template.logo_no_file'),
            'file.file' => trans('studio.template.logo_no_file'),
            'file.uploaded' => trans('studio.template.logo_too_large'),
            'file.max' => trans('studio.template.logo_too_large'),
        ];
    }
}
