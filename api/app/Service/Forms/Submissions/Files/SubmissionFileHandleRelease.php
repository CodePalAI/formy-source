<?php

namespace App\Service\Forms\Submissions\Files;

use Throwable;

final readonly class SubmissionFileHandleRelease
{
    public function __construct(
        public int $stripe,
        public bool $unlockSucceeded,
        public bool $closeSucceeded,
        public ?Throwable $unlockFailure,
        public ?Throwable $closeFailure,
    ) {
    }

    public function confirmed(): bool
    {
        return $this->unlockSucceeded && $this->closeSucceeded
            && $this->unlockFailure === null && $this->closeFailure === null;
    }
}
