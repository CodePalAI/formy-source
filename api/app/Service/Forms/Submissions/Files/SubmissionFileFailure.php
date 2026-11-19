<?php

namespace App\Service\Forms\Submissions\Files;

enum SubmissionFileFailure: string
{
    case Unavailable = 'submission_file_unavailable';
    case InvalidIntent = 'submission_file_invalid_intent';
    case InvalidSource = 'submission_file_invalid_source';
    case InvalidPrepared = 'submission_file_invalid_prepared';
    case InvalidState = 'submission_file_invalid_state';
    case Capacity = 'submission_file_capacity';
    case Backlog = 'submission_file_cleanup_backlog';
    case Busy = 'submission_file_busy';
    case Expired = 'submission_file_expired';
    case Tampered = 'submission_file_tampered';
    case IoForbidden = 'submission_file_io_forbidden';
    case IoFailed = 'submission_file_io_failed';
    case ReferenceRequired = 'submission_file_reference_required';
}
