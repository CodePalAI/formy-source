<?php

namespace App\Service\Forms\Computed;

/**
 * Server-side mirror of `client/lib/forms/computed/formatDuration.js`.
 *
 * A time-difference computed field stores a signed number of seconds; every
 * display surface formats that number. This class serves the server-rendered
 * surfaces — email notifications, exports and the PDF — so a respondent and an
 * admin read exactly the same string.
 *
 * The two implementations are pinned together by
 * `client/test/fixtures/computed-parity.json`, asserted here by
 * `DurationFormatterParityTest` and by Vitest on the client. Change one side
 * and the other side's suite fails.
 *
 * Granularity is minutes: the date picker is `HH:mm`, so emitting a seconds
 * component would imply a precision the form cannot capture.
 */
class DurationFormatter
{
    public const FORMATS = [
        'hours_minutes',
        'days_hours',
        'clock',
        'minutes',
        'decimal_hours',
    ];

    public const STYLES = ['long', 'short'];

    public const DEFAULT_FORMAT = 'hours_minutes';
    public const DEFAULT_STYLE = 'long';

    private const SECONDS_PER_MINUTE = 60;
    private const MINUTES_PER_HOUR = 60;
    private const MINUTES_PER_DAY = 24 * self::MINUTES_PER_HOUR;

    /**
     * `clock` and `decimal_hours` are numeric read-outs (`03:30`, `3.5`) that
     * must render left-to-right even inside an RTL form.
     */
    private const LTR_FORMATS = ['clock', 'decimal_hours'];

    public static function isLtrFormat(?string $format): bool
    {
        return in_array($format, self::LTR_FORMATS, true);
    }

    /**
     * @param  mixed  $seconds  Signed duration in seconds.
     * @param  array{format?: string, style?: string, hideZeroUnits?: bool, locale?: string}  $options
     * @return string|null Formatted duration, or null when the input is not a finite number.
     */
    public static function format(mixed $seconds, array $options = []): ?string
    {
        $numericSeconds = self::toFiniteNumber($seconds);
        if ($numericSeconds === null) {
            return null;
        }

        $locale = self::resolveLocale($options['locale'] ?? null);
        $style = in_array($options['style'] ?? null, self::STYLES, true) ? $options['style'] : self::DEFAULT_STYLE;
        $format = in_array($options['format'] ?? null, self::FORMATS, true) ? $options['format'] : self::DEFAULT_FORMAT;
        $hideZeroUnits = ($options['hideZeroUnits'] ?? true) !== false;

        $sign = $numericSeconds < 0 ? '-' : '';
        $totalMinutes = (int) round(abs($numericSeconds) / self::SECONDS_PER_MINUTE);

        if ($format === 'clock') {
            $hours = intdiv($totalMinutes, self::MINUTES_PER_HOUR);
            $minutes = $totalMinutes % self::MINUTES_PER_HOUR;

            return $sign . str_pad((string) $hours, 2, '0', STR_PAD_LEFT) . ':' . str_pad((string) $minutes, 2, '0', STR_PAD_LEFT);
        }

        if ($format === 'minutes') {
            return $sign . self::unit('minute', $totalMinutes, $locale, $style);
        }

        if ($format === 'decimal_hours') {
            $hours = round($totalMinutes / self::MINUTES_PER_HOUR, 2);

            return $sign . self::unit('hour', $hours, $locale, $style);
        }

        /*
         * `days_hours` carries minutes too. Dropping them made a 50h30m stay
         * read "יומיים ושעתיים" — half an hour deleted from the answer — and
         * collapsed anything under an hour to "0 שעות". Empty units are
         * dropped as usual, so a whole-hour duration still reads
         * "יומיים ו-3 שעות".
         */
        $parts = $format === 'days_hours'
            ? [
                ['unit' => 'day', 'value' => intdiv($totalMinutes, self::MINUTES_PER_DAY)],
                ['unit' => 'hour', 'value' => intdiv($totalMinutes % self::MINUTES_PER_DAY, self::MINUTES_PER_HOUR)],
                ['unit' => 'minute', 'value' => $totalMinutes % self::MINUTES_PER_HOUR],
            ]
            : [
                ['unit' => 'hour', 'value' => intdiv($totalMinutes, self::MINUTES_PER_HOUR)],
                ['unit' => 'minute', 'value' => $totalMinutes % self::MINUTES_PER_HOUR],
            ];

        $visible = $hideZeroUnits
            ? array_values(array_filter($parts, fn (array $part) => $part['value'] !== 0))
            : $parts;

        // A zero duration must still read as a duration. Falling through to an
        // empty string here would render a blank label mid-form.
        if (count($visible) === 0) {
            $visible = [$parts[count($parts) - 1]];
        }

        $segments = array_map(
            fn (array $part) => self::unit($part['unit'], $part['value'], $locale, $style),
            $visible
        );

        return $sign . self::joinSegments($segments, $locale, $style);
    }

    /**
     * Hebrew has a dual form: one hour is `שעה`, two is `שעתיים`, three is
     * `3 שעות`. Spelling out 1 and 2 instead of emitting `1 שעות` is what makes
     * the output read as written Hebrew rather than as a machine dump.
     *
     * `דקה` has no living dual, so 2 is spelled `שתי דקות` (feminine numeral).
     *
     * Short style abbreviates only where Hebrew actually has an accepted
     * abbreviation — `שע׳` and `דק׳`. There is none for days, so days are
     * spelled out in both styles; `N ימ׳` is not a word a reader recognises.
     */
    private static function unit(string $unit, int|float $value, string $locale, string $style): string
    {
        $number = self::formatNumber($value);
        $isOne = self::equals($value, 1);
        $isTwo = self::equals($value, 2);

        if ($locale === 'he') {
            $day = $isOne ? 'יום' : ($isTwo ? 'יומיים' : $number . ' ימים');

            if ($style === 'short') {
                return match ($unit) {
                    'day' => $day,
                    'hour' => $number . ' שע׳',
                    default => $number . ' דק׳',
                };
            }

            return match ($unit) {
                'day' => $day,
                'hour' => $isOne ? 'שעה' : ($isTwo ? 'שעתיים' : $number . ' שעות'),
                default => $isOne ? 'דקה' : ($isTwo ? 'שתי דקות' : $number . ' דקות'),
            };
        }

        if ($style === 'short') {
            return match ($unit) {
                'day' => $number . 'd',
                'hour' => $number . 'h',
                default => $number . 'm',
            };
        }

        return match ($unit) {
            'day' => $number . ' ' . ($isOne ? 'day' : 'days'),
            'hour' => $number . ' ' . ($isOne ? 'hour' : 'hours'),
            default => $number . ' ' . ($isOne ? 'minute' : 'minutes'),
        };
    }

    /**
     * Hebrew joins with the prefix `ו`, which attaches directly to a word
     * (`שעה ודקה`) but takes a hyphen before a numeral (`3 שעות ו-30 דקות`).
     *
     * Three or more segments read as a list — everything but the last is
     * joined with a comma, so `days_hours` renders `יומיים, 3 שעות ו-30 דקות`.
     */
    private static function joinSegments(array $segments, string $locale, string $style): string
    {
        if (count($segments) === 0) {
            return '';
        }

        if (count($segments) === 1) {
            return $segments[0];
        }

        if ($style === 'short') {
            return implode(' ', $segments);
        }

        $last = array_pop($segments);
        $head = implode(', ', $segments);

        if ($locale === 'he') {
            $connector = preg_match('/^[0-9]/', $last) === 1 ? ' ו-' : ' ו';

            return $head . $connector . $last;
        }

        return $head . ' and ' . $last;
    }

    private static function resolveLocale(mixed $locale): string
    {
        $normalized = strtolower(trim((string) ($locale ?? '')));
        $normalized = preg_split('/[-_]/', $normalized)[0] ?? '';

        return $normalized === 'he' ? 'he' : 'en';
    }

    private static function equals(int|float $value, int $target): bool
    {
        return abs($value - $target) < 0.000001;
    }

    private static function formatNumber(int|float $value): string
    {
        if (self::equals($value, (int) $value) || (float) $value === floor((float) $value)) {
            return (string) (int) round((float) $value);
        }

        // Trim trailing zeros so 3.50 reads as 3.5.
        return rtrim(rtrim(number_format((float) $value, 2, '.', ''), '0'), '.');
    }

    private static function toFiniteNumber(mixed $value): ?float
    {
        if (is_int($value) || is_float($value)) {
            return is_finite((float) $value) ? (float) $value : null;
        }

        if (is_string($value)) {
            $trimmed = trim($value);
            if ($trimmed === '' || !is_numeric($trimmed)) {
                return null;
            }

            return (float) $trimmed;
        }

        return null;
    }
}
