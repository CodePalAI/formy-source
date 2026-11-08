<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\ResolvesAiWorkspace;
use App\Http\Requests\Concerns\ValidatesFormDocuments;
use App\Service\AI\AiAttachmentTypes;
use App\Service\Plans\PlanPolicy;
use Illuminate\Foundation\Http\FormRequest;

/**
 * One file on its way into staging, ahead of an AI request.
 *
 * Staging is not an AI call, so nothing here is metered or charged. An author
 * who attaches the wrong scan and removes it has spent nothing, which is the
 * only way a picker is safe to use before you have decided what to write.
 *
 * Like {@see AiReadDocumentRequest}, this is deliberately not gated on the
 * `file_upload` feature: that flag governs what a form's *respondents* may
 * attach, a cost we carry indefinitely. This file is an input to one call and
 * is deleted as soon as the model has read it.
 */
class AiAttachmentRequest extends FormRequest
{
    use ResolvesAiWorkspace;
    use ValidatesFormDocuments;

    public function rules()
    {
        return [
            'file' => $this->documentFileRules(
                $this->file('file'),
                AiAttachmentTypes::MAX_KILOBYTES_PER_FILE,
            ),
            'workspace_id' => 'nullable|integer',
        ];
    }

    public function messages()
    {
        return [
            'file.mimes' => trans('validation.ai_document_mimes'),
            'file.max' => trans('validation.ai_document_max'),
        ];
    }

    protected function passedValidation()
    {
        // Entitlement, not metering. An account that cannot use AI at all
        // should be told so at the picker rather than after the upload.
        PlanPolicy::assertCanUseAiGeneration($this->user(), $this->aiWorkspace());
    }
}
