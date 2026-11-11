<?php

namespace App\Service\Forms\Submissions\Files;

use Illuminate\Support\Str;

final readonly class SubmissionFileReference
{
    private function __construct(public string $id, public string $generation)
    {
    }

    public static function fromString(string $reference): self
    {
        $parts = explode(':', $reference, 4);
        if (count($parts) !== 3 || $parts[0] !== 'native-file'
            || !Str::isUuid($parts[1]) || !Str::isUuid($parts[2])) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }

        return new self($parts[1], $parts[2]);
    }

    public function value(): string
    {
        return 'native-file:'.$this->id.':'.$this->generation;
    }
}
