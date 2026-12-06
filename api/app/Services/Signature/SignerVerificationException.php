<?php

declare(strict_types=1);

namespace App\Services\Signature;

use RuntimeException;

/**
 * Thrown when a signer-identity OTP request or confirmation cannot proceed.
 *
 * The {@see self::$reason} drives a stable, localisable client response without
 * leaking internals. {@see self::$retryAfter} carries a cooldown hint (seconds)
 * for rate-limited cases.
 */
class SignerVerificationException extends RuntimeException
{
    public const REASON_COOLDOWN = 'cooldown';
    public const REASON_TOO_MANY_ATTEMPTS = 'too_many_attempts';
    public const REASON_INVALID_CODE = 'invalid_code';
    public const REASON_EXPIRED = 'expired';

    public function __construct(
        public readonly string $reason,
        public readonly ?int $retryAfter = null,
    ) {
        parent::__construct($reason);
    }
}
