<?php

namespace App\Services\BatchFill;

use App\Service\Forms\PrefillLinkValue;
use Carbon\CarbonImmutable;

/**
 * One cell of a batch fill list, read the way the form will read the answer.
 *
 * Delegates to PrefillLinkValue, the product's one reading of "a value the
 * owner typed for a field": "1,450" and "₪350" are numbers, "050-1234567" is an
 * Israeli phone number, "2" is "חבילה 2" when only one option says so, and a
 * payment card number is refused before it is stored anywhere. Two readings of
 * the same text in two places would let a value a link accepts be one a list
 * rejects, or the other way round.
 */
final class BatchFillCellNormalizer
{
    public const CARD_NUMBER = 'card_number';
    public const INVALID_VALUE = 'invalid_value';
    public const INVALID_OPTION = 'invalid_option';
    public const AMBIGUOUS_OPTION = 'ambiguous_option';
    public const UNSUPPORTED = 'unsupported_field';
    public const TOO_LONG = 'too_long';

    private const REASONS = [
        PrefillLinkValue::CARD_NUMBER => self::CARD_NUMBER,
        PrefillLinkValue::INVALID_VALUE => self::INVALID_VALUE,
        PrefillLinkValue::INVALID_OPTION => self::INVALID_OPTION,
        PrefillLinkValue::AMBIGUOUS_OPTION => self::AMBIGUOUS_OPTION,
        PrefillLinkValue::UNSUPPORTED => self::UNSUPPORTED,
    ];

    /**
     * @param  array<string, mixed>  $field
     * @return array{ok: bool, empty: bool, value: mixed, sensitive: bool, reason: ?string, options: list<string>}
     */
    public static function normalize(array $field, mixed $raw, ?CarbonImmutable $today = null): array
    {
        if (self::isBlank($raw)) {
            return self::result(true, true, null);
        }

        $values = self::candidates($field, $raw);
        if ($values === []) {
            return self::result(true, true, null);
        }

        $limit = (int) config('batch_fill.max_cell_length', 2000);
        foreach ($values as $value) {
            if (mb_strlen($value) > $limit) {
                return self::result(false, false, null, self::TOO_LONG);
            }
        }

        $probe = $field;
        unset($probe['pdf_display_mode']);

        $resolved = PrefillLinkValue::resolve($probe, $values, $today);

        // A choice field given one value with a comma in it is first read as
        // one label, because labels can hold commas ("חבילה 1, בסיס"). Only if
        // that fails is it read as several answers.
        if (!$resolved['ok'] && ($field['type'] ?? null) === 'multi_select' && count($values) === 1) {
            $split = self::split($values[0]);
            if (count($split) > 1) {
                $retry = PrefillLinkValue::resolve($probe, $split, $today);
                if ($retry['ok'] || ($retry['reason'] ?? null) === PrefillLinkValue::CARD_NUMBER) {
                    $resolved = $retry;
                }
            }
        }

        if (!$resolved['ok']) {
            $reason = self::REASONS[$resolved['reason']] ?? self::INVALID_VALUE;

            // Kept as typed so the owner can see and fix it, never when it is
            // a card number: that must not be stored at all.
            $kept = $reason === self::CARD_NUMBER ? null : self::display($raw);

            return self::result(false, false, $kept, $reason, $resolved['options'] ?? []);
        }

        return self::result(true, false, self::stored($field, $resolved['params']), null, [], (bool) ($resolved['sensitive'] ?? false));
    }

    /**
     * Whether a stored value counts as empty, the way a submission would.
     */
    public static function isBlank(mixed $value): bool
    {
        // An unticked checkbox is an answer, so `false` is not blank.
        if ($value === null) {
            return true;
        }
        if (is_string($value)) {
            return trim($value) === '';
        }
        if (is_array($value)) {
            return array_filter($value, static fn ($item) => !self::isBlank($item)) === [];
        }

        return false;
    }

    /**
     * @return list<string>
     */
    private static function candidates(array $field, mixed $raw): array
    {
        if (is_bool($raw)) {
            return [$raw ? 'true' : 'false'];
        }
        if (is_array($raw)) {
            return array_values(array_filter(
                array_map(static fn ($item): string => is_scalar($item) ? trim((string) $item) : '', $raw),
                static fn (string $item): bool => $item !== '',
            ));
        }
        if (!is_scalar($raw)) {
            return [];
        }

        $value = trim((string) $raw);

        return $value === '' ? [] : [$value];
    }

    /**
     * @return list<string>
     */
    private static function split(string $value): array
    {
        $parts = preg_split('/\s*[;\n]\s*/u', $value) ?: [];
        if (count($parts) <= 1) {
            $parts = preg_split('/\s*,\s*/u', $value) ?: [];
        }

        return array_values(array_filter(array_map('trim', $parts), static fn (string $part): bool => $part !== ''));
    }

    /**
     * The shape a submission stores: numbers as numbers, a checkbox as a
     * boolean, several choices as a list, everything else as text.
     *
     * @param  list<array{0: string, 1: string}>  $params
     */
    private static function stored(array $field, array $params): mixed
    {
        $type = $field['type'] ?? null;
        $values = array_map(static fn (array $param): string => $param[1], $params);

        return match ($type) {
            'multi_select' => $values,
            'checkbox' => ($values[0] ?? 'false') === 'true',
            'number', 'rating', 'scale', 'slider' => self::number($values[0] ?? ''),
            default => $values[0] ?? null,
        };
    }

    private static function number(string $value): int|float|string
    {
        if (preg_match('/^-?\d+$/', $value) === 1 && strlen(ltrim($value, '-')) <= 15) {
            return (int) $value;
        }

        return is_numeric($value) ? (float) $value : $value;
    }

    private static function display(mixed $raw): ?string
    {
        if (is_array($raw)) {
            return implode(', ', array_map(static fn ($item) => is_scalar($item) ? (string) $item : '', $raw));
        }

        return is_scalar($raw) ? trim((string) $raw) : null;
    }

    /**
     * @param  list<string>  $options
     * @return array{ok: bool, empty: bool, value: mixed, sensitive: bool, reason: ?string, options: list<string>}
     */
    private static function result(bool $ok, bool $empty, mixed $value, ?string $reason = null, array $options = [], bool $sensitive = false): array
    {
        return [
            'ok' => $ok,
            'empty' => $empty,
            'value' => $value,
            'sensitive' => $sensitive,
            'reason' => $reason,
            'options' => array_values($options),
        ];
    }
}
