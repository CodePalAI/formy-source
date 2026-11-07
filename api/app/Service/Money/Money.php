<?php

namespace App\Service\Money;

/**
 * Decimal money on strings and BCMath, never binary floats.
 *
 * `0.1 + 0.2` is not `0.3` in a float, and money that is a cent off cannot be
 * taken back once it is on a tax document or charged to a card. Input often
 * arrives from form answers, so it is untrusted and may be locale-formatted,
 * blank or hostile. Parsing is strict: ambiguity is rejected, never guessed.
 *
 * Shared by Morning (documents) and payments (charges). Amounts that leave
 * Formy as integers use minor units (agorot): `toMinor()` / `fromMinor()`.
 */
final class Money
{
    /** Currency minor units. */
    public const SCALE = 2;

    /** Exchange rates need more precision than money. */
    public const RATE_SCALE = 6;

    /**
     * Parse an untrusted value into a canonical decimal string.
     *
     * @throws MoneyValueException when the value is not an unambiguous number
     */
    public static function parse(mixed $value, string $field, int $scale = self::SCALE): string
    {
        if (is_int($value)) {
            return self::round((string) $value, $scale);
        }

        if (is_float($value)) {
            // A float that reached us already lost precision, but rejecting
            // it outright would break legitimate numeric JSON. Serialize with
            // enough digits that the round-trip is exact, then work in
            // strings from here on.
            if (!is_finite($value)) {
                throw new MoneyValueException($field, 'not_numeric');
            }

            return self::round(rtrim(rtrim(sprintf('%.10F', $value), '0'), '.') ?: '0', $scale);
        }

        if (!is_string($value)) {
            throw new MoneyValueException($field, 'not_numeric');
        }

        $raw = trim($value);

        if ($raw === '') {
            throw new MoneyValueException($field, 'empty');
        }

        // Strip thousands separators only when they are unambiguous. A lone
        // comma (`1,5`) is a decimal comma in Hebrew/European input and a
        // thousands separator in English; refusing it is the only safe
        // reading.
        $normalized = str_replace(["\u{200f}", "\u{200e}", ' ', "\u{00a0}"], '', $raw);

        if (preg_match('/^-?\d{1,3}(,\d{3})+(\.\d+)?$/', $normalized) === 1) {
            $normalized = str_replace(',', '', $normalized);
        }

        if (preg_match('/^-?\d+(\.\d+)?$/', $normalized) !== 1) {
            throw new MoneyValueException($field, 'not_numeric');
        }

        return self::round($normalized, $scale);
    }

    /** Parse a value that must be strictly positive. */
    public static function parsePositive(mixed $value, string $field, int $scale = self::SCALE): string
    {
        $parsed = self::parse($value, $field, $scale);

        if (bccomp($parsed, '0', $scale) !== 1) {
            throw new MoneyValueException($field, 'not_positive');
        }

        return $parsed;
    }

    /** Parse a value that must not be negative. */
    public static function parseNonNegative(mixed $value, string $field, int $scale = self::SCALE): string
    {
        $parsed = self::parse($value, $field, $scale);

        if (bccomp($parsed, '0', $scale) === -1) {
            throw new MoneyValueException($field, 'negative');
        }

        return $parsed;
    }

    public static function add(string $a, string $b, int $scale = self::SCALE): string
    {
        return self::round(bcadd($a, $b, $scale + 4), $scale);
    }

    public static function multiply(string $a, string $b, int $scale = self::SCALE): string
    {
        return self::round(bcmul($a, $b, $scale + 4), $scale);
    }

    public static function divide(string $a, string $b, int $scale = self::SCALE): string
    {
        if (bccomp($b, '0', self::RATE_SCALE) === 0) {
            throw new MoneyValueException('divisor', 'not_positive');
        }

        return self::round(bcdiv($a, $b, $scale + 4), $scale);
    }

    /**
     * Half-up rounding on the string representation.
     *
     * bcmath truncates, and truncation systematically under-bills. Adding
     * half a unit at the target scale before truncating gives the half-up
     * behaviour accountants expect, in both directions.
     */
    public static function round(string $value, int $scale = self::SCALE): string
    {
        // Half a unit at the target scale: 0.005 for 2dp, 0.0000005 for 6dp.
        $half = bcdiv('5', bcpow('10', (string) ($scale + 1)), $scale + 1);
        $adjusted = bccomp($value, '0', $scale + 4) === -1
            ? bcsub($value, $half, $scale + 1)
            : bcadd($value, $half, $scale + 1);

        $rounded = bcadd($adjusted, '0', $scale);

        // bcmath emits "-0.00" for small negatives; normalize it away so
        // hashes and comparisons of the canonical string stay stable.
        return bccomp($rounded, '0', $scale) === 0 ? self::zero($scale) : $rounded;
    }

    public static function zero(int $scale = self::SCALE): string
    {
        return bcadd('0', '0', $scale);
    }

    /**
     * Comparisons use a scale wide enough for the rate scale, so a bound
     * check on a 6dp exchange rate is not silently truncated to 2dp.
     */
    public static function greaterThan(string $a, string $b): bool
    {
        return bccomp($a, $b, self::RATE_SCALE + 2) === 1;
    }

    public static function lessThan(string $a, string $b): bool
    {
        return bccomp($a, $b, self::RATE_SCALE + 2) === -1;
    }

    /** Equality at money scale: two amounts agree when they agree to the cent. */
    public static function equals(string $a, string $b): bool
    {
        return bccomp($a, $b, self::SCALE) === 0;
    }

    /** A canonical 2dp decimal string to integer minor units (agorot). */
    public static function toMinor(string $decimal): int
    {
        return (int) bcmul(self::round($decimal, self::SCALE), '100', 0);
    }

    /** Integer minor units to a canonical 2dp decimal string. */
    public static function fromMinor(int $minor): string
    {
        return bcdiv((string) $minor, '100', self::SCALE);
    }

    /**
     * How an amount reads to an Israeli business owner or payer: "₪1,250" or
     * "₪1,250.50". Whole shekels drop the agorot.
     */
    public static function formatIls(int $minor): string
    {
        $negative = $minor < 0;
        $abs = abs($minor);
        $shekels = intdiv($abs, 100);
        $agorot = $abs % 100;

        $text = '₪'.number_format($shekels).($agorot === 0 ? '' : '.'.str_pad((string) $agorot, 2, '0', STR_PAD_LEFT));

        return $negative ? '-'.$text : $text;
    }
}
