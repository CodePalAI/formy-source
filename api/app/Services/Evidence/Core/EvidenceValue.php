<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

use stdClass;

/**
 * Converts arbitrary decoded application data (form properties, answers) into the
 * value space the canonical encoder accepts (architecture §3.1): integers inside the
 * safe range stay integers, every other number becomes a decimal string, stdClass
 * becomes a JsonObject and member order is kept. The conversion is deterministic
 * and does not depend on PHP's precision ini settings.
 */
final class EvidenceValue
{
    private const MAX_SAFE_INTEGER = 9007199254740991;

    public static function normalize(mixed $value): mixed
    {
        if ($value === null || is_bool($value) || is_string($value)) {
            if (is_string($value) && ! mb_check_encoding($value, 'UTF-8')) {
                throw new EvidenceCoreException('invalid_json', 'Invalid UTF-8 string');
            }

            return $value;
        }
        if (is_int($value)) {
            return abs($value) > self::MAX_SAFE_INTEGER ? (string) $value : $value;
        }
        if (is_float($value)) {
            return self::decimalString($value);
        }
        if ($value instanceof JsonObject) {
            return JsonObject::fromEntries(array_map(
                static fn (array $entry): array => [$entry[0], self::normalize($entry[1])],
                $value->entries(),
            ));
        }
        if ($value instanceof stdClass) {
            $entries = [];
            foreach (get_object_vars($value) as $key => $member) {
                $entries[] = [(string) $key, self::normalize($member)];
            }

            return JsonObject::fromEntries($entries);
        }
        if (is_array($value)) {
            if (array_is_list($value)) {
                return array_map(self::normalize(...), $value);
            }
            $entries = [];
            foreach ($value as $key => $member) {
                $entries[] = [(string) $key, self::normalize($member)];
            }

            return JsonObject::fromEntries($entries);
        }

        throw new EvidenceCoreException('invalid_json', 'Unsupported value type ' . get_debug_type($value));
    }

    /**
     * Shortest decimal string that parses back to exactly the same double, laid out
     * like ECMAScript Number.prototype.toString: plain notation for exponents in
     * [-7, 21), exponent notation otherwise.
     */
    public static function decimalString(float $value): string
    {
        if (is_nan($value) || is_infinite($value)) {
            throw new EvidenceCoreException('invalid_json', 'Non-finite number');
        }
        if ($value == 0.0) {
            return '0';
        }

        $negative = $value < 0;
        $magnitude = abs($value);
        $digits = '';
        $exponent = 0;
        for ($precision = 0; $precision <= 16; $precision++) {
            $formatted = sprintf('%.' . $precision . 'e', $magnitude);
            if ((float) $formatted === $magnitude || $precision === 16) {
                [$mantissa, $power] = explode('e', $formatted);
                $digits = rtrim(str_replace('.', '', $mantissa), '0');
                $exponent = (int) $power;
                break;
            }
        }
        if ($digits === '') {
            $digits = '0';
        }

        $k = strlen($digits);
        $n = $exponent + 1;
        if ($k <= $n && $n <= 21) {
            $text = $digits . str_repeat('0', $n - $k);
        } elseif ($n > 0 && $n <= 21) {
            $text = substr($digits, 0, $n) . '.' . substr($digits, $n);
        } elseif ($n > -6 && $n <= 0) {
            $text = '0.' . str_repeat('0', -$n) . $digits;
        } else {
            $mantissa = $k === 1 ? $digits : $digits[0] . '.' . substr($digits, 1);
            $text = $mantissa . 'e' . ($n - 1 >= 0 ? '+' : '-') . abs($n - 1);
        }

        return ($negative ? '-' : '') . $text;
    }
}
