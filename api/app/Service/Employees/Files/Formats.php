<?php

namespace App\Service\Employees\Files;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Throwable;

/** How the onboarding documents print dates and money: 05/11/2026, ₪40. */
final class Formats
{
    public const TIMEZONE = 'Asia/Jerusalem';

    public static function date(CarbonInterface|string|null $value): ?string
    {
        $at = self::parse($value);

        return $at?->setTimezone(self::TIMEZONE)->format('d/m/Y');
    }

    public static function dateTime(CarbonInterface|string|null $value): ?string
    {
        $at = self::parse($value);

        return $at?->setTimezone(self::TIMEZONE)->format('d/m/Y H:i');
    }

    public static function money(mixed $value): ?string
    {
        if ($value === null || $value === '' || ! is_numeric($value)) {
            return null;
        }
        $number = (float) $value;

        return '₪' . (floor($number) === $number ? number_format($number, 0, '.', ',') : number_format($number, 2, '.', ','));
    }

    private static function parse(CarbonInterface|string|null $value): ?CarbonImmutable
    {
        if ($value === null || $value === '') {
            return null;
        }
        if ($value instanceof CarbonInterface) {
            return CarbonImmutable::instance($value);
        }

        try {
            // A bare date stays that date; an instant is shown in Israeli time.
            return preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)
                ? CarbonImmutable::createFromFormat('!Y-m-d', $value, self::TIMEZONE)
                : CarbonImmutable::parse($value)->setTimezone(self::TIMEZONE);
        } catch (Throwable) {
            return null;
        }
    }
}
