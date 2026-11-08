<?php

namespace App\Service\Forms\Submissions\Files;

use RuntimeException;
use Throwable;

final class SubmissionFileReleaseException extends RuntimeException
{
    public function __construct(
        public readonly SubmissionFileReleaseReport $release,
        public readonly ?Throwable $boundaryFailure,
        public readonly ?Throwable $workFailure,
    ) {
        parent::__construct('submission_file_release_unconfirmed', 0, $workFailure ?? $boundaryFailure);
    }
}
