<?php

namespace App\Integrations\Google\Sheets;

/**
 * Flattens an answer into the literal text of a spreadsheet cell.
 *
 * Everything Formy writes goes up as a literal, and that is deliberate: `RAW`
 * is what stops an answer beginning with `=` from being evaluated as a formula,
 * and text is what keeps a phone number, an invoice reference, or an ID from
 * being mangled into scientific notation.
 *
 * Which answers are the exception — the ones that have to reach the sheet as
 * real numbers, because totalling a column of amounts is the reason the owner
 * connected a spreadsheet at all — is not decided here. That is one rule,
 * `App\Service\Forms\NumericAnswer`, shared by every path that writes a cell:
 * the single-row sheet, the row-per-item sheet, and the xlsx export. This class
 * handles what is left, which is everything else.
 */
final class SheetValue
{
    /**
     * Flatten a value into the literal text of a cell.
     */
    public static function asText(mixed $value): string
    {
        if (is_array($value)) {
            return implode(', ', array_map(fn ($item) => self::asText($item), $value));
        }

        if (is_bool($value)) {
            return $value ? '1' : '0';
        }

        if ($value === null) {
            return '';
        }

        return (string) $value;
    }
}
