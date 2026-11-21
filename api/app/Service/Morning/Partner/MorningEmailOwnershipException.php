<?php

namespace App\Service\Morning\Partner;

use RuntimeException;

/**
 * Why an email-ownership code could not be sent or accepted.
 */
class MorningEmailOwnershipException extends RuntimeException
{
    public const COOLDOWN = 'email_code_cooldown';
    public const THROTTLED = 'email_code_throttled';
    public const EXPIRED = 'email_code_expired';
    public const INVALID = 'email_code_invalid';
    public const LOCKED = 'email_code_locked';

    public function __construct(
        public readonly string $reason,
        public readonly ?int $retryAfter = null,
        public readonly ?int $attemptsLeft = null,
    ) {
        parent::__construct($reason);
    }

    /** The owner-facing status: a wait is 429, a bad code is 422. */
    public function httpStatus(): int
    {
        return in_array($this->reason, [self::COOLDOWN, self::THROTTLED], true) ? 429 : 422;
    }
}
