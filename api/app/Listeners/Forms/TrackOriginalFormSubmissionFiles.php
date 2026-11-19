<?php

namespace App\Listeners\Forms;

use App\Events\Models\FormSubmissionUpdating;
use App\Service\Forms\SubmissionFileRegistryService;

/**
 * Registers the files the *previous* answers referenced, before an edit
 * overwrites them.
 *
 * Editing a submission replaces an upload's filename in `data` but leaves the
 * old object on disk. Without this pass that object becomes unreachable and is
 * never cleaned up, even when the submission is later deleted outright.
 */
class TrackOriginalFormSubmissionFiles
{
    public function __construct(private SubmissionFileRegistryService $fileRegistry)
    {
    }

    public function handle(FormSubmissionUpdating $event): void
    {
        // `getRawOriginal` returns the value as it sits in the database, which
        // for a JSON column is still an encoded string on a freshly-loaded
        // model but an array once the cast has been applied.
        $originalData = $event->submission->getRawOriginal('data');

        if (is_string($originalData)) {
            $originalData = json_decode($originalData, true);
        }

        if (is_array($originalData)) {
            $this->fileRegistry->track($event->submission, $originalData);
        }
    }
}
