<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\ResolvesAiWorkspace;
use App\Http\Requests\Concerns\ValidatesFormDocuments;
use App\Service\Plans\PlanPolicy;
use Illuminate\Foundation\Http\FormRequest;

/**
 * A batch of paper forms on their way into a workspace.
 *
 * The same upload as {@see AiReadDocumentRequest}, several at a time. The batch
 * size is the only real decision here: it has to be small enough that one HTTP
 * request completes on a normal connection, and large enough that an archive of
 * several hundred documents is a short sequence of uploads rather than a day of
 * clicking. The client sends batches back to back, so this is a chunk size, not
 * a limit on how much can be imported.
 */
class AiImportDocumentsRequest extends FormRequest
{
    use ResolvesAiWorkspace;
    use ValidatesFormDocuments;

    /** Per file. Same ceiling as a single upload. */
    public const MAX_KILOBYTES = AiReadDocumentRequest::MAX_KILOBYTES;

    /** Files per request. */
    public const MAX_FILES = 20;

    public function rules()
    {
        $rules = [
            'files' => ['required', 'array', 'min:1', 'max:' . self::MAX_FILES],
        ];

        foreach ((array) $this->file('files', []) as $index => $file) {
            $rules['files.' . $index] = $this->documentFileRules($file, self::MAX_KILOBYTES);
        }

        return $rules;
    }

    public function messages()
    {
        return [
            'files.max' => trans('validation.ai_document_batch_max', ['count' => self::MAX_FILES]),
            'files.*.mimes' => trans('validation.ai_document_mimes'),
            'files.*.max' => trans('validation.ai_document_max'),
        ];
    }

    /**
     * Entitlement is checked once here, for the batch. The per-document charge
     * happens in `AiCompletionAcceptance` as each read is accepted, so a batch
     * that runs out of allowance halfway stops there rather than being refused
     * whole — the documents already read are still imported.
     */
    protected function passedValidation()
    {
        PlanPolicy::assertCanUseAiGeneration($this->user(), $this->aiWorkspace());
    }
}
