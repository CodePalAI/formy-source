<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\ResolvesAiWorkspace;
use App\Rules\MaxJsonBytes;
use App\Service\AI\AiRequestLimits;
use App\Service\Plans\PlanPolicy;
use Illuminate\Foundation\Http\FormRequest;

class AiGenerateFieldsRequest extends FormRequest
{
    use ResolvesAiWorkspace;

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, mixed>
     */
    public function rules()
    {
        return [
            'fields_prompt' => 'required|string|max:' . AiRequestLimits::MAX_PROMPT_CHARS,
            'form_id' => 'nullable|integer|exists:forms,id',
            'workspace_id' => 'nullable|integer',
            'current_form_structure' => ['nullable', 'array', new MaxJsonBytes(AiRequestLimits::MAX_FORM_STRUCTURE_BYTES)],
            'current_form_structure.title' => 'nullable|string|max:255',
            'current_form_structure.properties' => 'nullable|array|max:' . AiRequestLimits::MAX_FORM_BLOCKS,
            'current_form_structure.properties.*' => 'array',
            'current_form_structure.properties.*.id' => 'nullable|string|max:255',
            'current_form_structure.properties.*.name' => 'nullable|string|max:2000',
            'current_form_structure.properties.*.type' => 'nullable|string|max:64',
            'generation_params' => 'nullable|array:presentation_style',
            'generation_params.presentation_style' => 'nullable|in:classic,focused',
        ];
    }

    /**
     * Tier-aware prompt-length cap. Implemented as a `passedValidation`
     * hook (rather than a `max:` validation rule) so over-limit prompts
     * surface as a structured `plan_limit` payload the editor can route
     * to the `ai_prompt_chars` upgrade scenario instead of a generic
     * 422 validation toast.
     */
    protected function passedValidation()
    {
        // AI generation is a paid capability (Lite and up). Gate access before
        // the tier length cap so Free users receive the `ai_generation`
        // upgrade scenario rather than a prompt-length error.
        PlanPolicy::assertCanUseAiGeneration($this->user(), $this->aiWorkspace());

        if ($this->user()) {
            PlanPolicy::assertAiPromptLength($this->user(), (string) $this->input('fields_prompt', ''), $this->aiWorkspace());
        }

        // Charging is coupled to completion persistence in
        // AiCompletionAcceptance, after this request is fully valid.
    }
}
