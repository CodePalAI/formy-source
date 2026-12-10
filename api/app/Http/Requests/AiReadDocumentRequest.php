<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\ResolvesAiWorkspace;
use App\Http\Requests\Concerns\ValidatesFormDocuments;
use App\Service\AI\Prompts\Form\ReadFormDocumentPrompt;
use App\Service\Plans\PlanPolicy;
use Illuminate\Foundation\Http\FormRequest;

/**
 * A paper form on its way to being read by the AI.
 *
 * Deliberately *not* gated on the `file_upload` feature. That flag governs
 * whether a form's respondents may attach files, which is a storage cost we
 * carry indefinitely; this upload is an input to one AI call and is deleted the
 * moment it has been read. Charging it against the same paid feature would put
 * the most persuasive thing the product does - photograph your contract, get it
 * back digital - behind the paywall it is supposed to sell.
 */
class AiReadDocumentRequest extends FormRequest
{
    use ResolvesAiWorkspace;
    use ValidatesFormDocuments;

    /**
     * 15MB. A phone photo of an A4 page lands around 3-5MB and a scanned
     * multi-page PDF rarely passes 10MB, so this clears real documents while
     * staying inside what base64 inflation can put on one API call.
     */
    public const MAX_KILOBYTES = 15360;

    public function rules()
    {
        return [
            'file' => $this->documentFileRules($this->file('file'), self::MAX_KILOBYTES),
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

    /**
     * Same ordering as `AiGenerateFormRequest`: prove access first, then charge
     * the tier's metered allowance last so a rejected upload never costs a
     * generation.
     *
     * There is no prompt-length check to run - the document *is* the prompt,
     * and its size is capped by the validation rules above.
     */
    protected function passedValidation()
    {
        PlanPolicy::assertCanUseAiGeneration($this->user(), $this->aiWorkspace());

        // Charging is coupled to completion persistence in
        // AiCompletionAcceptance, after this request is fully valid.
    }

    /**
     * Mime types the reader accepts, for surfacing in the UI.
     */
    public static function acceptedMimeTypes(): array
    {
        return array_merge(
            ReadFormDocumentPrompt::SUPPORTED_IMAGE_MIMES,
            ReadFormDocumentPrompt::SUPPORTED_DOCUMENT_MIMES
        );
    }
}
