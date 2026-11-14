<?php

namespace App\Service\Forms\Submissions\Files;

use JsonSerializable;
use LogicException;

/** Values alone prove nothing; validate the instance with SubmissionFileStripes::assertReleaseProof. */
final readonly class CompletionReleaseProof implements JsonSerializable
{
    public function __construct(
        public CompletionReleaseManifest $manifest,
        public bool $recovered,
        public SubmissionFileReleaseReport $release,
    ) {
    }

    public function __serialize(): array
    {
        throw new LogicException('Live release proofs cannot be serialized.');
    }

    public function __unserialize(array $data): void
    {
        throw new LogicException('Live release proofs cannot be restored.');
    }

    public function __clone(): void
    {
        throw new LogicException('Live release proofs cannot be cloned.');
    }

    public function jsonSerialize(): mixed
    {
        throw new LogicException('Live release proofs cannot be serialized.');
    }
}
