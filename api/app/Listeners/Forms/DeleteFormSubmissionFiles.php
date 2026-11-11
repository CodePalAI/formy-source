<?php

namespace App\Listeners\Forms;

use App\Events\Models\FormSubmissionDeleting;
use App\Service\Forms\StageFormSubmissionFileDeletions;

/**
 * Hands a deleted submission's files to the durable deletion queue.
 *
 * This used to delete objects inline and decrement the workspace quota on the
 * spot. Both responsibilities moved into
 * {@see \App\Jobs\Form\DeletePendingSubmissionFile}, which credits the quota
 * only after the object is confirmed gone — an inline delete that failed
 * against an unreachable object store previously left the file orphaned with
 * nothing left pointing at it, because the submission row was already gone.
 */
class DeleteFormSubmissionFiles
{
    public function __construct(private StageFormSubmissionFileDeletions $stageFileDeletions)
    {
    }

    public function handle(FormSubmissionDeleting $event): void
    {
        $this->stageFileDeletions->execute($event->submission);
    }
}
