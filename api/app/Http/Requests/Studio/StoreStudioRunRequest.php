<?php

namespace App\Http\Requests\Studio;

use App\Models\Studio\StudioDocument;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * A free-text request over an explicit selection or a library filter.
 */
class StoreStudioRunRequest extends FormRequest
{
    use StudioValidationNames;

    public function rules(): array
    {
        return [
            'instruction' => ['required', 'string', 'min:3', 'max:2000'],
            'document_ids' => ['nullable', 'array', 'min:1', 'max:' . (int) config('studio.runs.max_documents', 2000)],
            'document_ids.*' => ['string', 'uuid'],
            'filter' => ['nullable', 'array'],
            'filter.search' => ['nullable', 'string', 'max:200'],
            'filter.format' => ['nullable', Rule::in(StudioDocument::FORMATS)],
            'filter.language' => ['nullable', Rule::in(StudioDocument::LANGUAGES)],
            'filter.health' => ['nullable', Rule::in(StudioDocument::HEALTH_FILTERS)],
            'filter.folder' => ['nullable', 'string', 'max:500'],
            'filter.check' => ['nullable', 'string', 'max:64'],
        ];
    }

    /** @return list<string>|null */
    public function documentIds(): ?array
    {
        $ids = $this->input('document_ids');

        return is_array($ids) ? array_values(array_map('strval', $ids)) : null;
    }

    /** @return array<string, mixed>|null */
    public function filter(): ?array
    {
        $filter = $this->input('filter');

        return is_array($filter) ? array_intersect_key($filter, array_flip(['search', 'format', 'language', 'health', 'folder', 'check'])) : null;
    }
}
