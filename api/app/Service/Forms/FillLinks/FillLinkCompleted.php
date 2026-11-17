<?php

namespace App\Service\Forms\FillLinks;

/**
 * A personal fill link was answered. Dispatched after the submission's
 * transaction commits, so listeners always find the stored response.
 */
final class FillLinkCompleted
{
    public function __construct(
        public readonly string $fillLinkId,
        public readonly int $submissionId,
    ) {
    }
}
