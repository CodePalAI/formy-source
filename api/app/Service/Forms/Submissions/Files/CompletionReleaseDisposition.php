<?php

namespace App\Service\Forms\Submissions\Files;

use Throwable;

/** This snapshot is neither a commit receipt nor permission to publish. */
final readonly class CompletionReleaseDisposition
{
    public function __construct(
        public CompletionReleaseState $releaseState,
        public CompletionWriteObservation $writeObservation,
        public bool $callbackReturned,
        public bool $rootedWriteReturned,
        public bool $invocationEnded,
        public ?CompletionReleaseManifest $manifest,
        public ?SubmissionFileReleaseReport $release,
        public ?Throwable $boundaryFailure,
    ) {
    }
}
