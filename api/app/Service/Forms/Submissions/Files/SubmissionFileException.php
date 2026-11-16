<?php

namespace App\Service\Forms\Submissions\Files;

use RuntimeException;

final class SubmissionFileException extends RuntimeException
{
    public function __construct(public readonly SubmissionFileFailure $failure)
    {
        parent::__construct($failure->value);
    }
}
