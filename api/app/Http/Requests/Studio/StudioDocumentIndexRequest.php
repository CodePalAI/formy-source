<?php

namespace App\Http\Requests\Studio;

use App\Models\Studio\StudioDocument;
use App\Service\Studio\StudioLibrary;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StudioDocumentIndexRequest extends FormRequest
{
    public const MAX_IDS = 2000;

    public function rules(): array
    {
        return [
            'search' => ['nullable', 'string', 'max:200'],
            'format' => ['nullable', Rule::in(StudioDocument::FORMATS)],
            'language' => ['nullable', Rule::in(StudioDocument::LANGUAGES)],
            'health' => ['nullable', Rule::in(StudioDocument::HEALTH_FILTERS)],
            'folder' => ['nullable', 'string', 'max:500'],
            'check' => ['nullable', 'string', 'max:64'],
            'sort' => ['nullable', Rule::in(StudioLibrary::SORTS)],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
            'ids_only' => ['nullable', 'boolean'],
            'view' => ['nullable', Rule::in(['index'])],
        ];
    }

    /**
     * @return array{search: ?string, format: ?string, language: ?string, health: ?string, folder: ?string, check: ?string, sort: ?string}
     */
    public function filters(): array
    {
        return [
            'search' => $this->input('search'),
            'format' => $this->input('format'),
            'language' => $this->input('language'),
            'health' => $this->input('health'),
            'folder' => $this->input('folder'),
            'check' => $this->input('check'),
            'sort' => $this->input('sort'),
        ];
    }
}
