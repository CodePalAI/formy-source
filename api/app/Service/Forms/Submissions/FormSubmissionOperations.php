<?php

namespace App\Service\Forms\Submissions;

use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Forms\FormDefinitionOperations;
use App\Services\AnnualReport\AnnualReportResponseLock;
use Illuminate\Support\Facades\Gate;

final class FormSubmissionOperations
{
    public function __construct(private readonly FormDefinitionOperations $forms)
    {
    }

    public function read(User $actor, Form $target, int $submissionId): FormSubmission
    {
        return $this->forms->read($actor, $target, function (Form $form) use ($actor, $submissionId) {
            $submission = $form->submissions()->with('participants')->whereKey($submissionId)->firstOrFail();
            $submission->setRelation('form', $form);
            Gate::forUser($actor)->authorize('view', $submission);

            return $submission;
        });
    }

    public function replace(
        User $actor,
        Form $target,
        int $submissionId,
        int $expectedFormRevision,
        int $expectedSubmissionRevision,
        array $answers,
    ): FormSubmission {
        $submission = $target->submissions()->whereKey($submissionId)->firstOrFail();
        $submission->setRelation('form', $target);
        Gate::forUser($actor)->authorize('update', $submission);
        AnnualReportResponseLock::refuseOwnerEdit($submission, $actor, 'answers', request());
        $job = StoreFormSubmissionJob::forOwner(
            $actor,
            $submission,
            $expectedFormRevision,
            $expectedSubmissionRevision,
            $answers,
        );
        $job->handle();

        return $job->committedSubmission();
    }
}
