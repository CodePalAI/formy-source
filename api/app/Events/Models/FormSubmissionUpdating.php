<?php

namespace App\Events\Models;

use App\Models\Forms\FormSubmission;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

/**
 * Fired before an edit overwrites a submission's answers, so the files the
 * *previous* answers referenced can still be registered. Once the update lands
 * those paths are unreachable from the model but the objects are still on disk.
 */
class FormSubmissionUpdating
{
    use Dispatchable;
    use SerializesModels;

    public function __construct(public FormSubmission $submission)
    {
    }
}
