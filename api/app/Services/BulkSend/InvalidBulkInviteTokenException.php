<?php

declare(strict_types=1);

namespace App\Services\BulkSend;

use RuntimeException;

/**
 * Thrown when a bulk fill invite is malformed, fails its signature check, or
 * has expired.
 *
 * Carries a machine-readable reason for the same reason its signing
 * counterpart does: "this link has expired" and "this link never existed" are
 * different situations for the person holding it. An expired invite can
 * honestly offer "ask the sender for a new one"; a forged one must not admit
 * that a batch exists at all.
 */
class InvalidBulkInviteTokenException extends RuntimeException
{
    public const REASON_MALFORMED = 'bulk_invite_invalid';
    public const REASON_EXPIRED = 'bulk_invite_expired';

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
