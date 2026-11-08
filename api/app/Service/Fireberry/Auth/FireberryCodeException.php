<?php

namespace App\Service\Fireberry\Auth;

use RuntimeException;

final class FireberryCodeException extends RuntimeException
{
    public function __construct(
        public readonly string $reason,
        public readonly ?int $retryAfter = null,
        public readonly ?int $attemptsLeft = null,
    ) {
        parent::__construct($reason);
    }
}
