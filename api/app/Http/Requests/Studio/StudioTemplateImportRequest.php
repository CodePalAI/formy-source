<?php

namespace App\Http\Requests\Studio;

use Illuminate\Foundation\Http\FormRequest;

/**
 * A file a quick template's header and footer are taken from: a new one
 * (`file`, a PDF, a Word file or a picture of up to 15 MB, judged by its
 * bytes in StudioTemplateImports), a form in the library (`document_id`), or
 * another page of one read before (`source_id`); and the page to read.
 */
class StudioTemplateImportRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'file' => ['required_without_all:document_id,source_id', 'nullable', 'file', 'max:' . (int) config('studio.templates.import.max_kilobytes', 15 * 1024)],
            'document_id' => ['nullable', 'string', 'max:64'],
            'source_id' => ['nullable', 'string', 'max:64'],
            'page' => ['nullable', 'integer', 'min:1', 'max:1000'],
        ];
    }

    public function messages(): array
    {
        $tooLarge = trans('studio.template.import.too_large');

        return [
            'file.required_without_all' => trans('studio.template.import.no_file'),
            'file.file' => trans('studio.template.import.unsupported'),
            'file.uploaded' => $tooLarge,
            'file.max' => $tooLarge,
            'page.*' => trans('studio.template.import.page_not_found'),
        ];
    }
}
