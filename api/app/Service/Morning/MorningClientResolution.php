<?php

namespace App\Service\Morning;

/**
 * The outcome of reconciling a submission's customer with Morning's client
 * list, plus whatever the document should reference.
 */
class MorningClientResolution
{
    public function __construct(
        public readonly MorningClientMatch $match,
        public readonly ?string $clientId,
        /** @var list<string> field names Formy filled in on an existing record */
        public readonly array $enrichedFields = [],
        public readonly int $candidateCount = 0,
    ) {
    }

    public function needsReview(): bool
    {
        return $this->match->needsReview();
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'match' => $this->match->value,
            'client_id' => $this->clientId,
            'enriched_fields' => $this->enrichedFields,
            'candidate_count' => $this->candidateCount,
        ];
    }
}
