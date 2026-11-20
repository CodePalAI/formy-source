<?php

namespace App\Service\Forms\Submissions\Files;

use LogicException;

/** Values are descriptive; only the issuing staging instance can admit this handle. */
final readonly class PreparedSubmissionFile
{
    public function __construct(
        public string $id,
        public string $generation,
        public string $fieldId,
        public int $bytes,
        public string $mimeType,
        public string $digest,
    ) {
    }

    public function __serialize(): array
    {
        throw new LogicException('Prepared native files cannot be serialized.');
    }

    /** Opaque identity only; constructing this string grants neither attachment nor retrieval. */
    public function reference(): string
    {
        return 'native-file:'.$this->id.':'.$this->generation;
    }

    public function __clone(): void
    {
        throw new LogicException('Prepared native files cannot be cloned.');
    }
}
