<?php

namespace App\Events\Evidence;

use Illuminate\Foundation\Events\Dispatchable;

/**
 * A protected evidence request moved to attention_required.
 */
class EvidenceRequestNeedsAttention
{
    use Dispatchable;

    public function __construct(
        public readonly string $requestId,
        public readonly string $reason,
    ) {
    }
}
