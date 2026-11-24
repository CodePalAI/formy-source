<?php

namespace App\Services\BatchFill;

/**
 * Which run item a pipeline write belongs to, and which outgoing messages the
 * owner switched off for that run. Carried by StoreFormSubmissionJob so the
 * item is marked created inside the same transaction as its response.
 */
final class BatchFillItemRef
{
    /**
     * @param  list<string>  $suppress  message kinds (BatchFillMessageKinds) not to send
     */
    public function __construct(
        public readonly int $runId,
        public readonly string $runUuid,
        public readonly int $itemId,
        public readonly string $rowKey,
        public readonly array $suppress = [],
    ) {
    }
}
