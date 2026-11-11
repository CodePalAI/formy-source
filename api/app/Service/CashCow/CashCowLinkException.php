<?php

namespace App\Service\CashCow;

use RuntimeException;

/** Why a link request could not be approved; each code has its own Hebrew answer. */
final class CashCowLinkException extends RuntimeException
{
    public const NOT_FOUND = 'not_found';

    public const EXPIRED = 'expired';

    public const NOT_ADMIN = 'not_admin';

    public const LINKED_ELSEWHERE = 'linked_elsewhere';

    public const UNAVAILABLE = 'unavailable';

    public function __construct(public readonly string $reason)
    {
        parent::__construct('CashCow link refused: '.$reason);
    }

    public function status(): int
    {
        return match ($this->reason) {
            self::NOT_FOUND => 404,
            self::NOT_ADMIN => 403,
            self::LINKED_ELSEWHERE => 409,
            self::UNAVAILABLE => 503,
            default => 410,
        };
    }
}
