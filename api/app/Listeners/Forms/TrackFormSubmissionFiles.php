<?php

namespace App\Listeners\Forms;

use App\Events\Models\FormSubmissionSaved;
use App\Service\Forms\SubmissionFileRegistryService;

/**
 * Registers a submission's files as they are written, so the deletion path can
 * find them later without reconstructing anything from data that will be gone.
 */
class TrackFormSubmissionFiles
{
    public function __construct(private SubmissionFileRegistryService $fileRegistry)
    {
    }

    public function handle(FormSubmissionSaved $event): void
    {
        $this->fileRegistry->track($event->submission, $event->submission->data ?? []);
        $this->fileRegistry->trackStamps($event->submission);

        // The rendered PDF is written by a later job that saves the submission
        // again, so this same listener picks it up on that pass.
        $this->fileRegistry->trackPdf($event->submission);
    }
}
