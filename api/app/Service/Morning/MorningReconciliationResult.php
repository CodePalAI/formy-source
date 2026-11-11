<?php

namespace App\Service\Morning;

/**
 * The result of one reconciliation attempt, with enough detail for an admin to
 * understand what happened without exposing the customer's document contents.
 */
class MorningReconciliationResult
{
    /**
     * @param array<int, array<string, mixed>> $candidates safe summaries only
     */
    public function __construct(
        public readonly MorningReconciliationOutcome $outcome,
        public readonly ?string $documentId = null,
        public readonly ?string $documentNumber = null,
        public readonly array $candidates = [],
        public readonly ?string $message = null,
    ) {
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'outcome' => $this->outcome->value,
            'document_id' => $this->documentId,
            'document_number' => $this->documentNumber,
            'candidate_count' => count($this->candidates),
            'candidates' => $this->candidates,
            'repeatable' => $this->outcome->isRepeatable(),
            'message' => $this->message,
        ];
    }
}
