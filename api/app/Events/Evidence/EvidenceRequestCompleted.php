<?php

namespace App\Events\Evidence;

use Illuminate\Foundation\Events\Dispatchable;

/**
 * A protected evidence request stored its verified completion (C).
 */
class EvidenceRequestCompleted
{
    use Dispatchable;

    public function __construct(public readonly string $requestId)
    {
    }
}
