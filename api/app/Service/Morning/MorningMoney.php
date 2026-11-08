<?php

namespace App\Service\Morning;

use App\Service\Money\Money;
use App\Service\Money\MoneyValueException;

/**
 * Decimal handling for values that end up on a tax document.
 *
 * The arithmetic lives in App\Service\Money\Money, which payments share; this
 * class keeps Morning's surface and its error type. A value Morning cannot
 * use raises MorningValueException, whose reason codes the editor turns into
 * Hebrew warnings next to the offending mapping.
 *
 * Parsing is deliberately strict: ambiguity is rejected rather than guessed
 * at, because a guess here becomes a legal document.
 */
class MorningMoney
{
    /** Currency minor units. Morning works to 2dp for supported currencies. */
    public const SCALE = Money::SCALE;

    /** Exchange rates need more precision than money. */
    public const RATE_SCALE = Money::RATE_SCALE;

    /**
     * Parse an untrusted value into a canonical decimal string.
     *
     * @throws MorningValueException when the value is not an unambiguous number
     */
    public static function parse(mixed $value, string $field, int $scale = self::SCALE): string
    {
        return self::morning(fn () => Money::parse($value, $field, $scale));
    }

    /**
     * Parse a value that must be strictly positive: a unit price of 0 is
     * legitimate, but a quantity or an exchange rate of 0 is not.
     */
    public static function parsePositive(mixed $value, string $field, int $scale = self::SCALE): string
    {
        return self::morning(fn () => Money::parsePositive($value, $field, $scale));
    }

    /**
     * Parse a value that must not be negative. Negative amounts belong to
     * credit documents, which V1 deliberately does not issue.
     */
    public static function parseNonNegative(mixed $value, string $field, int $scale = self::SCALE): string
    {
        return self::morning(fn () => Money::parseNonNegative($value, $field, $scale));
    }

    public static function multiply(string $a, string $b, int $scale = self::SCALE): string
    {
        return Money::multiply($a, $b, $scale);
    }

    public static function divide(string $a, string $b, int $scale = self::SCALE): string
    {
        return self::morning(fn () => Money::divide($a, $b, $scale));
    }

    /** Half-up rounding; see Money::round(). */
    public static function round(string $value, int $scale = self::SCALE): string
    {
        return Money::round($value, $scale);
    }

    public static function zero(int $scale = self::SCALE): string
    {
        return Money::zero($scale);
    }

    public static function greaterThan(string $a, string $b): bool
    {
        return Money::greaterThan($a, $b);
    }

    public static function lessThan(string $a, string $b): bool
    {
        return Money::lessThan($a, $b);
    }

    /**
     * Equality at money scale, not at rate scale: reconciliation compares an
     * amount Formy computed against one Morning rounded and stored, and those
     * are only ever expected to agree to the cent.
     */
    public static function equals(string $a, string $b): bool
    {
        return Money::equals($a, $b);
    }

    /**
     * @template T
     *
     * @param  callable(): T  $operation
     * @return T
     */
    private static function morning(callable $operation): mixed
    {
        try {
            return $operation();
        } catch (MoneyValueException $e) {
            throw new MorningValueException($e->field, $e->reason);
        }
    }
}
