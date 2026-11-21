<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use Illuminate\Support\Str;

class SubmissionUrlService
{
    /**
    * Get the public UUID identifier for a submission.
     *
     * @param FormSubmission $submission
     * @return string
     */
    public static function getSubmissionIdentifier(FormSubmission $submission): string
    {
        return $submission->initializePublicIdentifier();
    }

    /**
     * Get the submission identifier by submission ID.
    * Fetches the submission and returns its public UUID.
     *
     * @param Form $form
     * @param int $submissionId
     * @return string
     */
    public static function getSubmissionIdentifierById(Form $form, int $submissionId): string
    {
        $submission = $form->submissions()->find($submissionId);

        if (!$submission) {
            abort(404, trans('messages.public_form.submission_not_found'));
        }

        return self::getSubmissionIdentifier($submission);
    }

    public static function resolveSubmission(Form $form, string $identifier): ?FormSubmission
    {
        if (!Str::isUuid($identifier)) {
            return null;
        }

        return $form->submissions()
            ->where('public_id', $identifier)
            ->first();
    }

    /**
     * Build the edit URL for a submission.
     *
     * @param Form $form
     * @param FormSubmission|int $submission Submission instance or submission ID
     * @return string
     */
    public static function buildEditUrl(Form $form, FormSubmission|int $submission): string
    {
        $identifier = $submission instanceof FormSubmission
            ? self::getSubmissionIdentifier($submission)
            : self::getSubmissionIdentifierById($form, $submission);

        return $form->share_url . '?submission_id=' . $identifier;
    }

    /**
     * The edit link offered for a response, or null when its respondent may
     * not edit it: a signed response, whose edit would be refused.
     */
    public static function respondentEditUrl(Form $form, FormSubmission|int|null $submission): ?string
    {
        if ($submission === null) {
            return null;
        }
        $record = $submission instanceof FormSubmission
            ? $submission
            : $form->submissions()->whereKey($submission)->first();
        if ($record?->isSignedForRespondent()) {
            return null;
        }

        return self::buildEditUrl($form, $record ?? $submission);
    }
}
