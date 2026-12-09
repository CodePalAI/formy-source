<?php

namespace App\Service\Forms\Submissions\Files;

use Throwable;

/** A report is data; only SubmissionFileStripes can attest an actual release proof. */
final readonly class SubmissionFileReleaseReport
{
    /** @param list<SubmissionFileHandleRelease> $handles */
    public function __construct(public array $handles)
    {
    }

    /** @param array<int, resource> $handles */
    public static function close(array $handles): self
    {
        $results = [];
        foreach (array_reverse($handles, true) as $stripe => $handle) {
            $unlocked = false;
            $closed = false;
            $unlockFailure = null;
            $closeFailure = null;
            try {
                $unlocked = flock($handle, LOCK_UN);
            } catch (Throwable $exception) {
                $unlockFailure = $exception;
            }
            try {
                $closed = fclose($handle);
            } catch (Throwable $exception) {
                $closeFailure = $exception;
            }
            $results[] = new SubmissionFileHandleRelease($stripe, $unlocked, $closed, $unlockFailure, $closeFailure);
        }

        return new self($results);
    }

    public function confirmed(): bool
    {
        foreach ($this->handles as $handle) {
            if (!$handle instanceof SubmissionFileHandleRelease || !$handle->confirmed()) {
                return false;
            }
        }

        return true;
    }
}
