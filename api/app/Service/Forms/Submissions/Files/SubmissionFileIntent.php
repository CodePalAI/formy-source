<?php

namespace App\Service\Forms\Submissions\Files;

use LogicException;
use JsonSerializable;

final readonly class SubmissionFileIntent implements JsonSerializable
{
    public function __construct(public SubmissionFileTarget $target, public string $fieldId)
    {
        if (!preg_match('/\A[a-zA-Z0-9_-]{1,255}\z/', $fieldId)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
    }

    public function binding(): string
    {
        return hash('sha256', $this->target->binding().':'.$this->fieldId);
    }

    public function __serialize(): array
    {
        throw new LogicException('Native file intents cannot be serialized.');
    }

    public function __debugInfo(): array
    {
        return ['field_id' => $this->fieldId];
    }

    public function jsonSerialize(): never
    {
        throw new LogicException('Native file intents cannot be serialized.');
    }
}
