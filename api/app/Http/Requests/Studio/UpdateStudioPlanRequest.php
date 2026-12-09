<?php

namespace App\Http\Requests\Studio;

use App\Models\Studio\StudioRunOccurrence;
use App\Service\Studio\StudioPlan;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * A person's edits to a plan: rule fields, answers to its questions,
 * per-occurrence decisions, and "accept the suggestions" in bulk.
 */
class UpdateStudioPlanRequest extends FormRequest
{
    use StudioValidationNames;

    public function rules(): array
    {
        return [
            'rules' => ['nullable', 'array', 'max:20'],
            'rules.*.id' => ['required', 'string', 'max:16'],
            'rules.*.enabled' => ['nullable', 'boolean'],
            'rules.*.replace' => ['nullable', 'string', 'max:200'],
            'rules.*.text' => ['nullable', 'string', 'max:300'],
            'rules.*.value' => ['nullable', 'string', 'max:20'],
            'rules.*.placement' => ['nullable', Rule::in(StudioPlan::PLACEMENTS)],
            'rules.*.skip_if_present' => ['nullable', 'string', 'max:80'],
            'rules.*.only_if_changed' => ['nullable', 'boolean'],
            'rules.*.legal_contexts' => ['nullable', Rule::in(StudioPlan::LEGAL_POLICIES)],
            'rules.*.extra_variants' => ['nullable', 'array', 'max:30'],
            'rules.*.extra_variants.*' => ['string', 'max:200'],
            'rules.*.exceptions' => ['nullable', 'array', 'max:30'],
            'rules.*.exceptions.*' => ['string', 'max:200'],
            'rules.*.ambiguous' => ['nullable', 'array', 'max:10'],
            'rules.*.ambiguous.*.pattern' => ['required', 'string', 'max:200'],
            'rules.*.ambiguous.*.decision' => ['required', Rule::in(StudioPlan::AMBIGUOUS_DECISIONS)],
            'answers' => ['nullable', 'array', 'max:10'],
            'decisions' => ['nullable', 'array', 'max:5000'],
            'decisions.*' => ['nullable', Rule::in(['replace', 'keep'])],
            'accept_suggestions' => ['nullable', 'array'],
            'accept_suggestions.class' => ['nullable', Rule::in(StudioRunOccurrence::CLASSES)],
        ];
    }

    /** @return list<array<string, mixed>> */
    public function rulePatches(): array
    {
        return array_values(array_filter((array) $this->input('rules', []), 'is_array'));
    }

    /** @return array<string, mixed> */
    public function answers(): array
    {
        return (array) $this->input('answers', []);
    }

    /** @return array<string, ?string> */
    public function decisions(): array
    {
        return (array) $this->input('decisions', []);
    }

    public function acceptSuggestions(): ?array
    {
        return $this->has('accept_suggestions') ? (array) ($this->input('accept_suggestions') ?? []) : null;
    }
}
