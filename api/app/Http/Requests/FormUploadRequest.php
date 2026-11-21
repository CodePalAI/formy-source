<?php

namespace App\Http\Requests;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Forms\FormLogicPropertyResolver;
use App\Service\Forms\LogicHiddenAnswers;
use App\Services\AnnualReport\AnnualReportResponseLock;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Validator;

class FormUploadRequest extends FormRequest
{
    private ?FormSubmission $uploadSubmission = null;

    public function authorize(): bool
    {
        if ($form = $this->uploadForm()) {
            abort_if($form->workspace === null, 404);
            if ($submission = $this->uploadSubmission()) {
                Gate::authorize('update', $submission);
                AnnualReportResponseLock::refuseOwnerEdit($submission, $this->user(), 'upload', $this);
                abort_if($submission->isLockedForOwnerEdits(), 423, trans('messages.form_submission.signing_flow_locked'));
            } else {
                Gate::authorize('answer', $form);
            }
        }

        return true;
    }

    protected function prepareForValidation(): void
    {
        if (is_string($this->input('answers'))) {
            $answers = json_decode($this->input('answers'), true);
            if (is_array($answers)) {
                $this->merge(['answers' => $answers]);
            }
        }
    }

    public function rules(): array
    {
        return [
            'field_id' => $this->uploadForm()
                ? ['required', 'string', 'max:255', 'regex:/^[a-zA-Z0-9_-]+$/']
                : ['prohibited'],
            'answers' => ['sometimes', 'array'],
            // The route's persisted form is the only authority on tenancy.
            'form_id' => ['prohibited'],
            'workspace_id' => ['prohibited'],
            'submission_id' => ['prohibited'],
        ];
    }

    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator) {
            $form = $this->uploadForm();
            if ($validator->errors()->isNotEmpty() || $form === null) {
                return;
            }

            $answers = $this->input('answers', []);
            foreach ($form->properties as $property) {
                if (($property['type'] ?? null) === 'computed') {
                    unset($answers[$property['id']]);
                }
            }
            // A respondent's field shows or hides on the totals their screen
            // shows, which leave out the answers their path dropped.
            $answers = array_replace($answers, $this->uploadSubmission() === null
                ? LogicHiddenAnswers::computedValues($form, $answers)
                : app(ComputedFieldResolver::class)->resolveForForm($form, $answers));
            $field = $this->uploadField();
            // Said plainly, because "the file is invalid" sends the respondent
            // off to find a better file when no file would have been accepted.
            $isUploadField = ($field['type'] ?? null) === 'files'
                || (($field['type'] ?? null) === 'url' && ($field['file_upload'] ?? false));
            if ($field && $isUploadField && !$form->hasFeature('file_upload')) {
                $validator->errors()->add('field_id', trans('messages.form.uploads_unavailable'));

                return;
            }
            if (
                !$field
                || !in_array($field['type'] ?? null, ['files', 'url'], true)
                || !$form->hasFeature('file_upload')
                || (($field['type'] ?? null) === 'url' && !($field['file_upload'] ?? false))
                || ($field['pdf_display_mode'] ?? null) === 'pdf_only'
                || ($this->uploadSubmission() === null && FormLogicPropertyResolver::isHidden($field, $answers, $form))
                || FormLogicPropertyResolver::isDisabled($field, $answers, $form)
            ) {
                $validator->errors()->add('field_id', trans('messages.form.invalid_file'));
            }
        });
    }

    public function uploadForm(): ?Form
    {
        $form = $this->route('form');

        return $form instanceof Form ? $form : null;
    }

    public function uploadField(): ?array
    {
        return collect($this->uploadForm()?->properties ?? [])
            ->first(fn ($field) => ($field['id'] ?? null) === $this->input('field_id'));
    }

    public function uploadSubmission(): ?FormSubmission
    {
        if ($this->route('submission_id') === null) {
            return null;
        }

        return $this->uploadSubmission ??= $this->uploadForm()->submissions()
            ->whereKey($this->route('submission_id'))->firstOrFail()
            ->setRelation('form', $this->uploadForm());
    }

    /**
     * A file picked by someone answering the form, rather than by a workspace
     * member editing a saved response. A refusal by the owner's plan tells
     * the respondent nothing about that plan.
     */
    public function byRespondent(): bool
    {
        return $this->uploadForm() !== null && $this->route('submission_id') === null;
    }
}
