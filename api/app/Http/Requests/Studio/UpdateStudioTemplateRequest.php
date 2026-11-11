<?php

namespace App\Http\Requests\Studio;

use Illuminate\Foundation\Http\FormRequest;

/**
 * A template's changes: its name, the region a form's content goes into (a
 * part the analysis found, or a box drawn on a page, as fractions of the
 * page from its top-left corner; null for the suggested one), a Word
 * template's parts as the person marks them, the default, and a quick
 * template's fields.
 */
class UpdateStudioTemplateRequest extends FormRequest
{
    public function rules(): array
    {
        return StudioQuickTemplateRequest::fieldRules() + [
            'name_he' => ['sometimes', 'string', 'max:120'],
            'is_default' => ['sometimes', 'boolean'],
            'content_region' => ['sometimes', 'nullable', 'array'],
            // Which of the two it is, and that the box is inside the page, is judged in StudioTemplates.
            'content_region.part_id' => ['sometimes', 'nullable', 'string', 'max:64'],
            'content_region.page' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:50'],
            'content_region.box' => ['sometimes', 'nullable', 'array'],
            'content_region.box.x' => ['sometimes', 'numeric', 'between:0,1'],
            'content_region.box.y' => ['sometimes', 'numeric', 'between:0,1'],
            'content_region.box.w' => ['sometimes', 'numeric', 'between:0,1'],
            'content_region.box.h' => ['sometimes', 'numeric', 'between:0,1'],
            // A Word template's parts as the person marks them (each judged in StudioTemplates).
            'parts' => ['sometimes', 'array', 'max:60'],
            'parts.*.id' => ['required', 'string', 'max:64'],
            'parts.*.kind' => ['required', 'string', \Illuminate\Validation\Rule::in(\App\Service\Studio\StudioTemplateReading::PERSON_KINDS)],
        ];
    }

    protected function prepareForValidation(): void
    {
        $this->merge(StudioQuickTemplateRequest::normalized($this->all()));
    }

    public function messages(): array
    {
        $invalid = trans('studio.template.region_invalid');

        return StudioQuickTemplateRequest::fieldMessages() + [
            'content_region.array' => $invalid,
            'content_region.*' => $invalid,
            'parts.*' => trans('studio.template.part_not_found'),
        ];
    }

    /**
     * What was sent, as sent: a key left out stays as it is.
     *
     * @return array<string, mixed>
     */
    public function changes(): array
    {
        $changes = array_intersect_key($this->all(), $this->rules());
        if (array_key_exists('is_default', $changes)) {
            $changes['is_default'] = $this->boolean('is_default');
        }

        return $changes;
    }
}
