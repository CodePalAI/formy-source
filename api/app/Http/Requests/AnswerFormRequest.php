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
use Illuminate\Http\Exceptions\HttpResponseException;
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
        if (! $this->boolean('is_partial')) {
            return false;
        }

        // A save for later stands on its own switch: a form that collects
        // partial responses but no longer offers it (switched off, ruled out
        // by another setting, or past its plan) must not mail a link that
        // could then never open.
        if ($this->savesForLater()) {
            return $this->form->offersSaveForLater();
        }

        return $this->form->collectsPartialResponses();
    }

    /**
     * The respondent pressed "שמירה והמשך אחר כך": keep this draft on the
     * server and email them a link back to it.
     */
    public function savesForLater(): bool
    {
        return $this->has('save_for_later');
    }

    /**
     * Where the link goes, where the respondent was, and the language the
     * mail is written in. Checked apart from the answers, which a draft is
     * allowed to leave unfinished.
     *
     * @return array{email: string, page: ?int, history: array<int, int>, locale: string, resend: bool}
     */
    public function saveForLaterIntent(): array
    {
        $intent = \Illuminate\Support\Facades\Validator::make($this->only('save_for_later'), [
            'save_for_later' => ['required', 'array'],
            'save_for_later.email' => ['required', 'string', 'max:254', 'email:rfc,filter'],
            'save_for_later.page' => ['nullable', 'integer', 'min:0', 'max:1000'],
            'save_for_later.history' => ['nullable', 'array', 'max:1000'],
            'save_for_later.history.*' => ['integer', 'min:0', 'max:1000'],
            'save_for_later.locale' => ['nullable', 'string', 'max:12'],
            'save_for_later.resend' => ['nullable', 'boolean'],
            'save_for_later.quiet' => ['nullable', 'boolean'],
        ])->validate()['save_for_later'];
        // Keeping a saved link current: never a mail, so never a resend.
        $quiet = (bool) ($intent['quiet'] ?? false);
        $locale = in_array($intent['locale'] ?? null, ['he', 'en'], true)
            ? $intent['locale']
            : (in_array($this->form->language, [null, '', 'he'], true) ? 'he' : 'en');

        return [
            'email' => trim($intent['email']),
            'page' => isset($intent['page']) ? (int) $intent['page'] : null,
            'history' => array_map('intval', $intent['history'] ?? []),
            'locale' => $locale,
            'resend' => !$quiet && (bool) ($intent['resend'] ?? false),
            'quiet' => $quiet,
        ];
    }

    protected function prepareForValidation(): void
    {
        // Before anything else reads the request: a save the form no longer
        // offers (its owner switched it off or changed plan after the page
        // loaded) must not fall through and be validated, or even stored, as
        // a finished response.
        if ($this->savesForLater() && ! $this->isLegitimatePartialSubmission()) {
            throw new HttpResponseException(response()->json([
                'code' => 'save_for_later_unavailable',
                'message' => trans('messages.save_for_later.unavailable'),
            ], 403)->header('Cache-Control', 'no-store'));
        }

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
                // A page checked on the way (precognition) carries no stamps,
                // and an owner changing a response never applies one; the
                // stamps are checked with the final submit.
                stampsApply: !$this->isPrecognitive() && !$this->routeIs('open.forms.submissions.update'),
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
        $canResume = $this->form->acceptsPartialDrafts();
        if (!$canEdit && !$canResume) {
            return null;
        }
        $submission = SubmissionUrlService::resolveSubmission($this->form, $identifier);

        return $submission && ($canEdit || $submission->status === FormSubmission::STATUS_PARTIAL)
            ? $submission : null;
    }
}
