<?php

declare(strict_types=1);

namespace App\Services\Signing;

use RuntimeException;

/**
 * Thrown when a participant signing link is malformed, fails its signature
 * check, or has expired.
 *
 * Carries a machine-readable reason because the participant page renders a
 * materially different state for "this link expired" than for "this link never
 * existed", and someone staring at a legal document deserves to be told which
 * — an expired link offers "send me a new one", a forged one must not.
 */
class InvalidParticipantTokenException extends RuntimeException
{
    public const REASON_MALFORMED = 'signing_token_invalid';
    public const REASON_EXPIRED = 'signing_token_expired';

    public function __construct(string $message, public readonly string $reason = self::REASON_MALFORMED)
    {
        parent::__construct($message);
    }

    public static function malformed(string $message): self
    {
        return new self($message, self::REASON_MALFORMED);
    }

    public static function expired(string $message): self
    {
        return new self($message, self::REASON_EXPIRED);
    }
}
