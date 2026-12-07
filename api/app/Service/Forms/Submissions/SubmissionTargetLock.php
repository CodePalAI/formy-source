<?php

namespace App\Service\Forms\Submissions;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;

/** Target ordering only. Native actor/entitlement roots and authority belong to the caller. */
final class SubmissionTargetLock
{
    public static function forId(int $submissionId): ?FormSubmission
    {
        if (DB::transactionLevel() === 0) {
            throw new \LogicException('Response target locks require a native transaction.');
        }
        $hint = FormSubmission::whereKey($submissionId)->first(['id', 'form_id']);
        $formHint = $hint ? Form::whereKey($hint->form_id)->first(['id', 'workspace_id']) : null;
        if ($formHint === null) {
            return null;
        }
        $workspace = Workspace::whereKey($formHint->workspace_id)->lockForUpdate()->first();
        $form = Form::whereKey($formHint->id)->where('workspace_id', $formHint->workspace_id)->lockForUpdate()->first();
        if ($workspace === null || $form === null) {
            return null;
        }
        $form->setRelation('workspace', $workspace);

        return $form->submissions()->whereKey($submissionId)->lockForUpdate()->first()?->setRelation('form', $form);
    }
}
