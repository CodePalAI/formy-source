<?php

namespace App\Models\Forms;

use Illuminate\Database\Eloquent\Model;

/**
 * One storage object owned by a submission.
 *
 * Rows are written as files are attached and are never rewritten, so a
 * submission that was edited retains a row for the superseded upload as well as
 * the current one. That is deliberate: both objects exist on disk and both have
 * to be removed when the submission is deleted.
 */
class FormSubmissionFile extends Model
{
    protected $fillable = [
        'form_submission_id',
        'path',
        'path_hash',
        'workspace_id',
        'disk',
    ];
}
