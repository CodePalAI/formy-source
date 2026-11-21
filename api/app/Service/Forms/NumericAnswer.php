<?php

namespace App\Service\Forms;

/**
 * Whether an answer should reach a spreadsheet as a number rather than as text.
 *
 * A spreadsheet cell has a type, and a browser form field does not. Every answer
 * arrives as JSON, and a number field is rendered as a text input — it has to
 * be, because a native number input rejects the `-` and the decimal separator
 * while they are still being typed — so `300` is submitted, validated and stored
 * as the string `"300"`. Written through unchanged, Google stores a *text* cell
 * that merely looks like a number: the formula bar shows a leading `'`, `SUM`
 * ignores it, and a pivot table cannot aggregate it at all. For anyone using a
 * form to collect amounts, that is the whole point of the spreadsheet gone.
 *
 * The obvious fix — asking Google to parse every cell (`USER_ENTERED`) — trades
 * one bug for a worse one. Parsing is what makes `=IMPORTXML(...)` typed into a
 * free-text answer *execute* inside the owner's spreadsheet, and it is also what
 * turns `050-1234567` into a date and strips the leading zero off an invoice
 * number. So nothing here changes how a cell is written; it changes only what
 * type is *sent*, for the few field types whose answer is a quantity and
 * nothing else.
 *
 * Two conditions, both required:
 *
 * 1. **The field type is a quantity.** Decided by what the form author chose,
 *    never by what the value looks like. A phone number, an ID, a barcode or a
 *    reference code is text no matter how numeric it reads, because the author
 *    put it in a field that collects text.
 * 2. **The answer is an unambiguous plain number.** `300`, `-12.5`, `0.5`. Not
 *    `007` or `0501234567` — a leading zero is the one thing that says "this is
 *    an identifier, not a count", and converting it would silently destroy it.
 *    Not `1e3`, ` 300`, `+300` or `12,5` either: each has more than one
 *    defensible reading, and text preserves every one of them.
 *
 * Anything this class declines stays exactly the string it is today, so the
 * change can only ever move a cell from text to number — never the reverse, and
 * never into a formula.
 */
final class NumericAnswer
{
    /**
     * Field types whose answer is a quantity and nothing else.
     *
     * `computed` is deliberately absent. Its stored value is a formula result,
     * but what reaches a spreadsheet is what `ComputedDisplay` produced — a
     * duration in words, or the author's own template wrapped around the
     * number — so "is this cell a number" is a question about the template
     * rather than about the field. `computedValue()` answers it.
     */
    public const TYPES = ['number', 'rating', 'scale', 'slider'];

    /**
     * Digits a spreadsheet stores without losing any of them.
     *
     * Sheets and Excel both hold numbers as IEEE-754 doubles, which are exact to
     * 15 significant digits. A longer run of digits in a number field is not an
     * amount — it is an account or a card number someone put in the wrong field
     * — and converting it would round the tail away. Text keeps it intact.
     */
    private const MAX_SIGNIFICANT_DIGITS = 15;

    /**
     * A plain decimal: optional sign, digits, optional fractional part.
     *
     * Anchored, so no surrounding whitespace, currency symbol, thousands
     * separator or exponent can slip through.
     */
    private const PLAIN_DECIMAL = '/^-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/';

    /**
     * A zero that leads other digits — `007`, `0501234567`, `-04`.
     *
     * `0`, `0.5` and `-0.25` are ordinary numbers and are not matched: the zero
     * has to be followed by another *digit* to mean "significant leading zero".
     */
    private const LEADING_ZERO = '/^-?0[0-9]/';

    public static function isNumericField(mixed $type): bool
    {
        return is_string($type) && in_array($type, self::TYPES, true);
    }

    /**
     * The number this answer represents, or null when it must stay text.
     *
     * @param mixed $type  the form field's type
     * @param mixed $value the answer, as stored
     */
    public static function value(mixed $type, mixed $value): int|float|null
    {
        if (!self::isNumericField($type)) {
            return null;
        }

        // Already a JSON number — an API submission, or a slider. Nothing to
        // decide: it is written as the number it is, which is what happens
        // today.
        if (is_int($value)) {
            return $value;
        }

        if (is_float($value)) {
            return is_finite($value) ? $value : null;
        }

        // Booleans, nulls and arrays are not answers to a numeric field. They
        // reach a cell the way they always have.
        if (!is_string($value)) {
            return null;
        }

        if (preg_match(self::PLAIN_DECIMAL, $value) !== 1) {
            return null;
        }

        if (preg_match(self::LEADING_ZERO, $value) === 1) {
            return null;
        }

        if (strlen((string) preg_replace('/[^0-9]/', '', $value)) > self::MAX_SIGNIFICANT_DIGITS) {
            return null;
        }

        // Kept an integer when it was written as one, so a whole amount is not
        // handed to a spreadsheet as a float and rendered `300.0`.
        if (!str_contains($value, '.')) {
            return (int) $value;
        }

        $number = (float) $value;

        return is_finite($number) ? $number : null;
    }

    /**
     * The number a computed answer represents, or null when it must stay text.
     *
     * Takes the value as it reaches the cell, after `ComputedDisplay`. A bare
     * formula result — a score, a price, a count of days — is a quantity the
     * owner sorts and totals, so it gets the number field's test. The author's
     * sentence and a duration in words never pass that test, so they stay the
     * text the respondent read.
     */
    public static function computedValue(mixed $value): int|float|null
    {
        return self::value('number', $value);
    }
}
