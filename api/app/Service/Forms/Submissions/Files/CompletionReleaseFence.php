<?php

namespace App\Service\Forms\Submissions\Files;

use JsonSerializable;
use LogicException;
use WeakReference;

/** Descriptive values are not authority; the staging issuer admits the actual instance. */
final readonly class CompletionReleaseFence implements JsonSerializable
{
    private WeakReference $issuer;

    public function __construct(
        SubmissionFileStaging $issuer,
        public string $frameId,
        public string $targetBinding,
    ) {
        $this->issuer = WeakReference::create($issuer);
    }

    public function frameForStripes(): CompletionReleaseFrame
    {
        $issuer = $this->issuer->get();
        if (!$issuer instanceof SubmissionFileStaging) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }

        return $issuer->completionFrameForStripes($this);
    }

    public function __serialize(): array
    {
        throw new LogicException('Completion release fences cannot be serialized.');
    }

    public function __unserialize(array $data): void
    {
        throw new LogicException('Completion release fences cannot be restored.');
    }

    public function __clone(): void
    {
        throw new LogicException('Completion release fences cannot be cloned.');
    }

    public function jsonSerialize(): mixed
    {
        throw new LogicException('Completion release fences cannot be serialized.');
    }
}
