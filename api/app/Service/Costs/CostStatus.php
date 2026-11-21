<?php

namespace App\Service\Costs;

/**
 * What /admin/costs says about one vendor.
 *
 * Only `low`, `critical` and `error` need the owner; `setup` and `unknown`
 * describe what we cannot see, and `inactive` a vendor this deployment does
 * not use.
 */
final class CostStatus
{
    public const OK = 'ok';
    public const LOW = 'low';
    public const CRITICAL = 'critical';
    public const ERROR = 'error';
    public const SETUP = 'setup';
    public const UNKNOWN = 'unknown';
    public const INACTIVE = 'inactive';

    /** @return list<string> */
    public static function all(): array
    {
        return [self::OK, self::LOW, self::CRITICAL, self::ERROR, self::SETUP, self::UNKNOWN, self::INACTIVE];
    }

    public static function needsAttention(?string $status): bool
    {
        return in_array($status, [self::LOW, self::CRITICAL, self::ERROR], true);
    }

    /**
     * How bad a status is, for alerting: a move up this scale is news. An
     * error ranks above low because a check that cannot read a balance can no
     * longer warn about it, and below critical because the account may be fine.
     */
    public static function rank(?string $status): int
    {
        return match ($status) {
            self::CRITICAL => 3,
            self::ERROR => 2,
            self::LOW => 1,
            default => 0,
        };
    }

    /** The order the page and the alert strip list vendors in. */
    public static function sortOrder(?string $status): int
    {
        return match ($status) {
            self::CRITICAL => 0,
            self::LOW => 1,
            self::ERROR => 2,
            self::SETUP => 3,
            self::UNKNOWN => 4,
            self::OK => 5,
            default => 6,
        };
    }
}
