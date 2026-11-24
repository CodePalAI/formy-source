<?php

namespace App\Http\Requests\Studio;

use App\Models\Studio\StudioDocument;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * One chat message, optionally in a conversation and about a selection.
 */
class StudioChatRequest extends FormRequest
{
    use StudioValidationNames;

    public function rules(): array
    {
        return [
            'message' => ['required', 'string', 'min:1', 'max:2000'],
            'conversation_id' => ['nullable', 'string', 'uuid'],
        ] + self::scopeRules();
    }

    /**
     * A selection as the chat and a query without the model take it: the
     * forms it names, or the library filter it was made under.
     *
     * @return array<string, list<mixed>>
     */
    public static function scopeRules(): array
    {
        return [
            'scope' => ['nullable', 'array'],
            // A selection that names its forms names at least one: none is never the whole library.
            'scope.document_ids' => ['nullable', 'array', 'min:1', 'max:' . (int) config('studio.runs.max_documents', 2000)],
            'scope.document_ids.*' => ['string', 'uuid'],
            'scope.filter' => ['nullable', 'array'],
            'scope.filter.search' => ['nullable', 'string', 'max:200'],
            'scope.filter.format' => ['nullable', Rule::in(StudioDocument::FORMATS)],
            'scope.filter.language' => ['nullable', Rule::in(StudioDocument::LANGUAGES)],
            'scope.filter.health' => ['nullable', Rule::in(StudioDocument::HEALTH_FILTERS)],
            'scope.filter.folder' => ['nullable', 'string', 'max:500'],
            'scope.filter.check' => ['nullable', 'string', 'max:64'],
        ];
    }

    /** @return array{document_ids?: list<string>, filter?: array<string, mixed>}|null */
    public function scope(): ?array
    {
        return self::scopeOf((array) $this->input('scope', []));
    }

    /**
     * The forms a selection names, first; else the filter it was made under;
     * null for none, the whole library.
     *
     * @param  array<string, mixed>  $scope  as validated by {@see scopeRules()}
     * @return array{document_ids?: list<string>, filter?: array<string, mixed>}|null
     */
    public static function scopeOf(array $scope): ?array
    {
        $ids = $scope['document_ids'] ?? null;
        if (is_array($ids)) {
            return ['document_ids' => array_values(array_map('strval', $ids))];
        }

        $filter = $scope['filter'] ?? null;
        if (is_array($filter)) {
            $filter = array_filter(
                array_intersect_key($filter, array_flip(['search', 'format', 'language', 'health', 'folder', 'check'])),
                static fn ($value) => $value !== null && $value !== '',
            );

            return $filter === [] ? null : ['filter' => $filter];
        }

        return null;
    }
}
