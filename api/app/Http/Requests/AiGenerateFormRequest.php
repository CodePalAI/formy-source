<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\ResolvesAiWorkspace;
use App\Http\Requests\Concerns\ValidatesAiAttachments;
use App\Http\Requests\Concerns\ValidatesAiCompletionIds;
use App\Service\AI\AiRequestLimits;
use App\Service\AI\Prompts\Form\PresentationIntent;
use App\Service\Plans\PlanPolicy;
use Illuminate\Foundation\Http\FormRequest;

class AiGenerateFormRequest extends FormRequest
{
    use ResolvesAiWorkspace;
    use ValidatesAiAttachments;
    use ValidatesAiCompletionIds;

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, mixed>
     */
    public function rules()
    {
        return [
            // Required only when nothing is attached. A photograph of a paper
            // form is a complete request on its own - demanding a sentence
            // alongside it would make the author describe what they just handed
            // us.
            'form_prompt' => 'required_without:attachment_ids|nullable|string|max:' . AiRequestLimits::MAX_PROMPT_CHARS,
            'generation_params' => 'nullable|array:presentation_style,presentation_style_source',
            'generation_params.presentation_style' => 'nullable|in:classic,focused',
            // Who chose the style: the author on the control, the composer
            // reading the description, or nobody. Only an author's choice
            // keeps the server from reading the description itself; see
            // PresentationIntent.
            'generation_params.presentation_style_source' => 'nullable|in:' . implode(',', PresentationIntent::CLIENT_SOURCES),
            // The workspace the form is being created in. It decides whose
            // plan and whose AI quota apply; see AiWorkspaceContext.
            'workspace_id' => 'nullable|integer',

            // Present when the author reached generation by uploading a scan.
            // Naming that read here is what stops the import being billed
            // twice.
            'source_completion_id' => $this->sourceCompletionRules(),
        ] + $this->attachmentRules();
    }

    /**
     * Tier-aware prompt-length cap. See `AiGenerateFieldsRequest` for the
     * rationale: structured `plan_limit` payloads route the editor to the
     * `ai_prompt_chars` upgrade scenario instead of an inline 422 toast.
     */
    protected function passedValidation()
    {
        // AI generation is a paid capability (Lite and up). Gate access before
        // the tier length cap so Free users receive the `ai_generation`
        // upgrade scenario rather than a prompt-length error.
        PlanPolicy::assertCanUseAiGeneration($this->user(), $this->aiWorkspace());

        if ($this->user()) {
            PlanPolicy::assertAiPromptLength($this->user(), (string) $this->input('form_prompt', ''), $this->aiWorkspace());
        }

        $this->assertAttachmentsWithinPlan();

        // Charging is coupled to completion persistence in
        // AiCompletionAcceptance, after this request is fully valid.
    }
}
