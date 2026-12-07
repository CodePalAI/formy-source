<?php

declare(strict_types=1);

namespace App\Services\Evidence\Capture;

use RuntimeException;
use Throwable;

final class EvidenceUnavailable extends RuntimeException
{
    public function __construct(string $message = 'evidence_unavailable', public readonly int $retryAfter = 30, ?Throwable $previous = null)
    {
        parent::__construct($message, 0, $previous);
    }
}
