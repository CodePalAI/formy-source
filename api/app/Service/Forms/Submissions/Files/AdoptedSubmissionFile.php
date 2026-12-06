<?php

namespace App\Service\Forms\Submissions\Files;

final readonly class AdoptedSubmissionFile
{
    public function __construct(
        public string $id,
        public string $generation,
        public int $submissionId,
        public string $fieldId,
        public string $reference,
        public int $bytes,
    ) {
    }
}
