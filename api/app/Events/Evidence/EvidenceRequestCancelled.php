<?php

namespace App\Events\Evidence;

use Illuminate\Foundation\Events\Dispatchable;

/**
 * A protected evidence request was cancelled before its barrier.
 *
 * @phpstan-type Actor array{id: string, role: string, display: string}
 */
class EvidenceRequestCancelled
{
    use Dispatchable;

    /**
     * @param  array{id: string, role: string, display: string}  $actor
     */
    public function __construct(
        public readonly string $requestId,
        public readonly array $actor,
    ) {
    }
}
