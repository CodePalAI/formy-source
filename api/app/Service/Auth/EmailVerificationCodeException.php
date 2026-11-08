<?php

namespace App\Service\Auth;

/**
 * A code request or confirmation that failed for a reason the caller must
 * distinguish, because each one needs different copy: "wait 30 seconds" is not
 * "that code is wrong" is not "ask for a new one".
 */
class EmailVerificationCodeException extends \Exception
{
    public function __construct(
        public readonly string $reason,
        public readonly ?int $retryAfter = null,
        public readonly ?int $attemptsLeft = null,
    ) {
        parent::__construct($reason);
    }
}
