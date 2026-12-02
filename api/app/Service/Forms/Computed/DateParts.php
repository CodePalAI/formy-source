<?php

namespace App\Service\Forms\Computed;

class DateParts
{
    public const PARTS = ['month', 'year', 'day'];

    /**
     * Preserve the entered calendar date, not its date after a timezone conversion.
     *
     * @return array{year: int, month: int, day: int}|null
     */
    public static function fromAnswer(mixed $value): ?array
    {
        if (is_array($value)) {
            $value = $value[0] ?? ($value['start_date'] ?? null);
        }

        if (is_int($value) || is_float($value)) {
            if (!is_finite((float) $value) || $value < -62135596800 || $value >= 253402300800) {
                return null;
            }
            $stamp = (int) floor($value);
            return [
                'year' => (int) gmdate('Y', $stamp),
                'month' => (int) gmdate('n', $stamp),
                'day' => (int) gmdate('j', $stamp),
            ];
        }

        if (!is_string($value) || preg_match(
            '/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(Z|[+-](\d{2}):?(\d{2}))?)?$/',
            trim($value),
            $parts,
        ) !== 1) {
            return null;
        }

        $year = (int) $parts[1];
        $month = (int) $parts[2];
        $day = (int) $parts[3];
        if (!checkdate($month, $day, $year)) {
            return null;
        }
        if ((int) ($parts[4] ?? 0) > 23 || (int) ($parts[5] ?? 0) > 59 || (int) ($parts[6] ?? 0) > 59
            || (int) ($parts[8] ?? 0) > 23 || (int) ($parts[9] ?? 0) > 59) {
            return null;
        }

        return compact('year', 'month', 'day');
    }

    public static function part(mixed $value, string $part): ?float
    {
        if (!in_array($part, self::PARTS, true)) {
            return null;
        }
        $parts = self::fromAnswer($value);
        return $parts === null ? null : (float) $parts[$part];
    }

    public static function substituteReferences(string $formula, array $values, array $scalesById): ?string
    {
        preg_match_all(
            '/\b(MONTH|YEAR|DAY)\s*\(\s*((?:\(\s*)*)\{([a-zA-Z0-9_-]+)\}/i',
            $formula,
            $calls,
            PREG_SET_ORDER | PREG_OFFSET_CAPTURE,
        );

        $expression = '';
        $copiedThrough = 0;
        foreach ($calls as $match) {
            $start = $match[0][1];
            $end = $start + strlen($match[0][0]);
            $closeCount = 1 + substr_count($match[2][0], '(');
            $closed = true;
            for ($count = 0; $count < $closeCount; $count++) {
                while ($end < strlen($formula) && ctype_space($formula[$end])) {
                    $end++;
                }
                if (($formula[$end] ?? null) !== ')') {
                    $closed = false;
                    break;
                }
                $end++;
            }
            if (!$closed) {
                continue;
            }
            $result = ($scalesById[$match[3][0]] ?? null) === 'instant'
                ? self::part($values[$match[3][0]] ?? null, strtolower($match[1][0]))
                : null;
            if ($result === null) {
                return null;
            }
            $expression .= substr($formula, $copiedThrough, $start - $copiedThrough) . '(' . (int) $result . ')';
            $copiedThrough = $end;
        }
        return $expression . substr($formula, $copiedThrough);
    }
}
