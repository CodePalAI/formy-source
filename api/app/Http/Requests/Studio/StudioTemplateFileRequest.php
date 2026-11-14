<?php

namespace App\Http\Requests\Studio;

use Illuminate\Foundation\Http\FormRequest;

/**
 * A Word file for a template (new, or in place of a template's file). Only
 * the size is judged here; DOC or DOCX is read from the file's bytes in
 * `StudioTemplates`.
 */
class StudioTemplateFileRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'file' => ['required', 'file', 'max:' . (int) config('studio.upload.max_kilobytes', 25 * 1024)],
            'name_he' => ['nullable', 'string', 'max:120'],
        ];
    }

    public function messages(): array
    {
        return [
            'file.required' => trans('studio.template.no_file'),
            'file.file' => trans('studio.template.no_file'),
            'file.uploaded' => trans('studio.template.too_large', ['mb' => self::megabytes()]),
            'file.max' => trans('studio.template.too_large', ['mb' => self::megabytes()]),
            'name_he.max' => trans('studio.template.name_too_long'),
        ];
    }

    private static function megabytes(): int
    {
        return (int) round((int) config('studio.upload.max_kilobytes', 25 * 1024) / 1024);
    }
}
