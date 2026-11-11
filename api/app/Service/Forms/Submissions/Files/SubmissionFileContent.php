<?php

namespace App\Service\Forms\Submissions\Files;

use JsonSerializable;
use LogicException;

final readonly class SubmissionFileContent implements JsonSerializable
{
    public function __construct(
        private SubmissionFileDescriptor $metadata,
        private string $contents,
    ) {
        if (strlen($contents) !== $metadata->size) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
    }

    public function descriptor(): SubmissionFileDescriptor
    {
        return $this->metadata;
    }

    public function body(): string
    {
        return $this->contents;
    }

    public function __serialize(): array
    {
        throw new LogicException('Native file content cannot be serialized.');
    }

    public function jsonSerialize(): never
    {
        throw new LogicException('Native file content cannot be serialized.');
    }

    public function __unserialize(array $data): never
    {
        throw new LogicException('Native file content cannot be unserialized.');
    }

    public function __debugInfo(): array
    {
        return ['bytes' => $this->metadata->size];
    }
}
