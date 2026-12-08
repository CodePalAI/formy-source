<?php

namespace App\Service\Forms\AutoNumber;

/**
 * How a running number reads: an optional prefix, then the number padded with
 * zeros to a minimum width. `2027-` and 4 digits turn 44 into `2027-0044`.
 *
 * The value stored on a response is this formatted string, so a later change of
 * prefix or padding never rewrites a number that was already issued.
 *
 * Mirrored by `client/lib/forms/auto-number.js`; both are pinned by
 * `client/test/fixtures/auto-number-parity.json`.
 */
final class AutoNumberFormat
{
    public const PREFIX_MAX_LENGTH = 20;

    public const MIN_DIGITS_MAX = 10;

    /** Twelve digits: past anything a receipt book or ticket queue reaches. */
    public const NUMBER_MAX = 999_999_999_999;

    /**
     * Letters of any script, ASCII digits, the separators people put in
     * receipt numbers, and the Hebrew geresh and gershayim (ק׳). Words may be
     * separated by single spaces. Nothing that changes text direction or is
     * invisible: the value is read in emails, PDFs and spreadsheets.
     */
    public const PREFIX_PATTERN = '/^[\p{L}0-9\-_\/.#\x{05F3}\x{05F4}]+(?: [\p{L}0-9\-_\/.#\x{05F3}\x{05F4}]+)*$/u';

    public static function format(?string $prefix, ?int $minDigits, int $number): string
    {
        return (self::normalizePrefix($prefix) ?? '')
            . str_pad((string) $number, self::normalizeMinDigits($minDigits) ?? 0, '0', STR_PAD_LEFT);
    }

    /** @param array<string, mixed> $field */
    public static function forField(array $field, int $number): string
    {
        return self::format(
            self::normalizePrefix($field['auto_increment_prefix'] ?? null),
            self::normalizeMinDigits($field['auto_increment_min_digits'] ?? null),
            $number,
        );
    }

    /**
     * A run of numbers as people write it: `1044–1052`, or with a prefix,
     * whose own dash would make an en dash ambiguous, `2027-0044 עד 2027-0052`.
     */
    public static function range(?string $prefix, ?int $minDigits, int $from, int $to, string $locale = 'he'): string
    {
        if ($from > $to) {
            [$from, $to] = [$to, $from];
        }
        $first = self::format($prefix, $minDigits, $from);
        if ($from === $to) {
            return $first;
        }
        $last = self::format($prefix, $minDigits, $to);
        if (self::normalizePrefix($prefix) === null) {
            return $first . '–' . $last;
        }

        return $first . ($locale === 'en' ? ' to ' : ' עד ') . $last;
    }

    /**
     * The number a stored value was issued as under this format, or null when
     * the value is not exactly what this format would produce.
     */
    public static function parse(?string $prefix, ?int $minDigits, string $value): ?int
    {
        $prefix = self::normalizePrefix($prefix) ?? '';
        if ($prefix !== '' && !str_starts_with($value, $prefix)) {
            return null;
        }
        $digits = substr($value, strlen($prefix));
        if (!preg_match('/^[0-9]{1,15}$/', $digits)) {
            return null;
        }
        $number = (int) $digits;
        if ($number < 1 || $number > self::NUMBER_MAX) {
            return null;
        }

        return self::format($prefix, $minDigits, $number) === $value ? $number : null;
    }

    public static function normalizePrefix(mixed $prefix): ?string
    {
        if (!is_string($prefix)) {
            return null;
        }
        $prefix = trim($prefix);

        return $prefix === '' ? null : $prefix;
    }

    public static function normalizeMinDigits(mixed $minDigits): ?int
    {
        if ($minDigits === null || $minDigits === '' || is_bool($minDigits)) {
            return null;
        }
        if (is_string($minDigits) && ctype_digit($minDigits)) {
            $minDigits = (int) $minDigits;
        }
        if (!is_int($minDigits) || $minDigits < 1) {
            return null;
        }

        return min($minDigits, self::MIN_DIGITS_MAX);
    }

    public static function isValidPrefix(mixed $prefix): bool
    {
        if ($prefix === null || $prefix === '') {
            return true;
        }

        return is_string($prefix)
            && $prefix === trim($prefix)
            && mb_strlen($prefix) <= self::PREFIX_MAX_LENGTH
            && preg_match(self::PREFIX_PATTERN, $prefix) === 1;
    }

    public static function isValidMinDigits(mixed $minDigits): bool
    {
        return $minDigits === null
            || (is_int($minDigits) && $minDigits >= 1 && $minDigits <= self::MIN_DIGITS_MAX);
    }

    public static function isValidNumber(mixed $number): bool
    {
        return is_int($number) && $number >= 1 && $number <= self::NUMBER_MAX;
    }
}
