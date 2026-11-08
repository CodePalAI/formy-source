<?php

namespace App\Http\Requests;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Rules\ValidHCaptcha;
use App\Rules\ValidReCaptcha;
use App\Service\Forms\SubmissionUrlService;
use App\Service\Forms\Submissions\SubmissionAnswerMode;
use App\Service\Forms\Submissions\SubmissionAnswerValidator;
use App\Service\Forms\CaptchaConfig;
use App\Services\AnnualReport\AnnualReportResponseLock;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class AnswerFormRequest extends FormRequest
{
    public Form $form;

    private ?SubmissionAnswerValidator $answers = null;

    public function __construct(Request $request)
    {
        $this->form = $request->route('form') ?? $request->form;
    }

    public function rules(): array
    {
        $rules = $this->answerValidator()->rules();
        if (!$this->isLegitimatePartialSubmission() && $this->form->use_captcha) {
            $provider = $this->form->captcha_provider === 'hcaptcha' ? 'hcaptcha' : 'recaptcha';
            if (CaptchaConfig::isVerifiable($provider)) {
                CaptchaConfig::warnIfUnrenderable($provider, $this->form->slug);
                $rules[$provider === 'recaptcha' ? 'g-recaptcha-response' : 'h-captcha-response'] =
                    [$provider === 'recaptcha' ? new ValidReCaptcha() : new ValidHCaptcha()];
            }
        }

        return $rules;
    }

    public function authorize(): bool
    {
        if (!$this->routeIs('open.forms.submissions.update')) {
            return true;
        }
        $submission = $this->form->submissions()->findOrFail($this->route('submission_id'));
        $submission->setRelation('form', $this->form);
        if ($this->user()?->can('update', $submission) !== true) {
            return false;
        }
        // Before validation, so the owner hears why rather than which answer
        // failed: a signed annual report is locked against every change.
        AnnualReportResponseLock::refuseOwnerEdit($submission, $this->user(), 'answers', $this);

        return true;
    }

    public function attributes(): array
    {
        return $this->answerValidator()->attributes();
    }

    public function messages(): array
    {
        return $this->answerValidator()->messages();
    }

    public function withValidator($validator): void
    {
        $this->answerValidator()->withValidator($validator);
    }

    public function isLegitimatePartialSubmission(): bool
    {
        return $this->boolean('is_partial') && $this->form->enable_partial_submissions
            && $this->form->workspace?->hasFeature('partial_submissions');
    }

    protected function prepareForValidation(): void
    {
        // Formy: a personal fill link's known and locked answers are the
        // sender's, whatever the browser sent; they are set before the answer
        // validator reads the request.
        $enforced = \App\Service\Forms\FillLinks\FillLinkSubmissions::enforcedAnswers(
            $this->form,
            $this->input(\App\Service\Forms\FillLinks\FillLinkSubmissions::REQUEST_KEY),
        );
        if ($enforced !== []) {
            $this->merge($enforced);
        }

        $this->merge($this->answerValidator()->prepare());
    }

    private function answerValidator(): SubmissionAnswerValidator
    {
        if ($this->answers === null) {
            $original = $this->originalSubmission();
            $this->answers = new SubmissionAnswerValidator(
                $this->form,
                $this->all(),
                $original?->data ?? [],
                $this->isLegitimatePartialSubmission() ? SubmissionAnswerMode::Partial : SubmissionAnswerMode::Complete,
                $original?->id,
            );
        }

        return $this->answers;
    }

    /**
     * The stored response this request replaces, when the caller may replace it.
     */
    private function originalSubmission(): ?FormSubmission
    {
        if ($this->routeIs('open.forms.submissions.update')) {
            $submission = $this->form->submissions()->find($this->route('submission_id'));

            return $submission && $this->user()?->can('update', $submission) ? $submission : null;
        }
        $identifier = $this->input('submission_hash') ?? $this->input('submission_id');
        if (!is_string($identifier) || !Str::isUuid($identifier)) {
            return null;
        }
        $canEdit = $this->form->editable_submissions && $this->form->hasFeature('editable_submissions');
        $canResume = $this->form->enable_partial_submissions && $this->form->hasFeature('partial_submissions');
        if (!$canEdit && !$canResume) {
            return null;
        }
        $submission = SubmissionUrlService::resolveSubmission($this->form, $identifier);

        return $submission && ($canEdit || $submission->status === FormSubmission::STATUS_PARTIAL)
            ? $submission : null;
    }
}
