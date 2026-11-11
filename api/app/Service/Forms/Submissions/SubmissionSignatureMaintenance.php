<?php

namespace App\Service\Forms\Submissions;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;

final class SubmissionSignatureMaintenance
{
    public function backfillSigned(Form $target, int $submissionId): bool
    {
        return DB::transaction(function () use ($target, $submissionId): bool {
            $workspace = Workspace::whereKey($target->workspace_id)->lockForUpdate()->firstOrFail();
            $form = Form::whereKey($target->id)->where('workspace_id', $workspace->id)->lockForUpdate()->firstOrFail();
            $submission = $form->submissions()->whereKey($submissionId)->lockForUpdate()->first();
            if ($submission === null || $submission->is_signed) {
                return false;
            }
            $definition = clone $form;
            $definition->properties = array_merge($form->properties ?? [], $form->removed_properties ?? []);
            if (!FormSubmission::dataContainsSignature($definition, $submission->data)
                && !is_array(($submission->meta ?? [])['signature_evidence'] ?? null)) {
                return false;
            }

            FormSubmission::withoutTimestamps(fn () => $submission->forceFill(['is_signed' => true])->saveQuietly());

            return true;
        });
    }
}
