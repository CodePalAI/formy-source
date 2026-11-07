<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\ResolvesAiWorkspace;
use App\Service\AI\AiRequestLimits;
use App\Service\Plans\PlanPolicy;
use Illuminate\Foundation\Http\FormRequest;

class AiGenerateFormulaRequest extends FormRequest
{
    use ResolvesAiWorkspace;

    /**
     * The field list is supplied by the editor rather than loaded from the
     * form, because a formula is usually written against unsaved edits — the
     * author adds two number fields and asks for their sum before saving. It is
     * therefore treated as untrusted input and bounded here: only ids, names
     * and types are accepted, so a caller cannot smuggle arbitrary content into
     * the prompt.
     */
    public function rules(): array
    {
        return [
            'formula_prompt' => 'required|string|max:' . AiRequestLimits::MAX_PROMPT_CHARS,
            'form_id' => 'nullable|integer|exists:forms,id',
            'workspace_id' => 'nullable|integer',
            'context' => 'nullable|array:title,field_id,existing_formula,available_fields',
            'context.title' => 'nullable|string|max:255',
            'context.field_id' => 'nullable|string|max:255',
            'context.existing_formula' => 'nullable|string|max:1024',
            'context.available_fields' => 'nullable|array|max:200',
            'context.available_fields.*' => 'array:id,name,type',
            'context.available_fields.*.id' => 'required|string|max:255',
            'context.available_fields.*.name' => 'nullable|string|max:255',
            'context.available_fields.*.type' => 'nullable|string|max:64',
        ];
    }

    protected function passedValidation(): void
    {
        // Same gate as the other AI entry points: paid capability first, so a
        // Free user gets the upgrade scenario rather than a length error.
        PlanPolicy::assertCanUseAiGeneration($this->user(), $this->aiWorkspace());

        if ($this->user()) {
            PlanPolicy::assertAiPromptLength($this->user(), (string) $this->input('formula_prompt', ''), $this->aiWorkspace());
        }

        // Charging is coupled to completion persistence in
        // AiCompletionAcceptance, after this request is fully valid.
    }
}
