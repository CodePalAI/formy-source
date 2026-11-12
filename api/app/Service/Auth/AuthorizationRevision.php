<?php

namespace App\Service\Auth;

use OverflowException;
use UnexpectedValueException;

final class AuthorizationRevision
{
    public const MAX = 2147483647;

    public static function valid(mixed $value): bool
    {
        return is_int($value) && $value >= 1 && $value <= self::MAX;
    }

    public static function next(mixed $value): int
    {
        if (! self::valid($value)) {
            throw new UnexpectedValueException('Invalid authorization revision.');
        }
        if ($value === self::MAX) {
            throw new OverflowException('Authorization revision exhausted.');
        }

        return $value + 1;
    }
}
