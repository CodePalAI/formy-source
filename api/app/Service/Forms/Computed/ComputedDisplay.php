<?php

namespace App\Service\Forms\Computed;

/**
 * Server-side mirror of `resolveComputedDisplay` in
 * `client/lib/forms/computed/timeDifference.js`.
 *
 * A time-difference computed field stores a signed number of seconds. Every
 * human-facing surface — the submissions table, the CSV/Excel export, the
 * notification email, the PDF — must render the same humanised string, or an
 * admin and a respondent end up reading different answers to the same
 * question.
 *
 * Pinned to the client implementation by the shared fixture
 * `client/test/fixtures/computed-parity.json`.
 */
class ComputedDisplay
{
    public const MODE_NUMBER = 'number';
    public const MODE_TIME_DIFFERENCE = 'time_difference';

    public const NEGATIVE_TEXT = 'text';
    public const NEGATIVE_SHOW = 'show';
    public const NEGATIVE_HIDE = 'hide';

    /**
     * Two hours-only endpoints carry no date, so a shift that runs 22:00 →
     * 06:00 subtracts to −16h when the author means +8h. `overnight` reads a
     * negative result as "the end is on the next day" and adds a day to it.
     * The editor only offers it for an hours-only pair.
     */
    public const NEGATIVE_OVERNIGHT = 'overnight';

    private const NEGATIVE_BEHAVIORS = [self::NEGATIVE_TEXT, self::NEGATIVE_SHOW, self::NEGATIVE_HIDE, self::NEGATIVE_OVERNIGHT];

    private const SECONDS_PER_DAY = 86400;

    private const DISPLAY_TEMPLATE_TOKEN = '{value}';

    public const DISPLAY_TEMPLATE_MAX_LENGTH = 255;

    /**
     * Turn a negative clock difference into the duration the author asked for.
     *
     * Applied where the value is *stored*, not only where it is rendered, so
     * that logic conditions, payment amounts and formulas that reference the
     * field all read the same 8 hours the submissions table shows. Wrapping in
     * the display layer alone would let "show the overtime question when the
     * stay exceeds 6h" silently compare against −16h.
     *
     * Takes the whole property rather than the bare behavior so the mode gate
     * cannot be forgotten by a caller: switching a field back to number mode
     * leaves `negative_behavior` behind on a property the editor no longer
     * shows it on, and `{price} - {discount}` must not quietly gain a day.
     *
     * Two clock times can never be more than a day apart, so a shortfall
     * beyond that is not a midnight crossing — it is a dated pair the option
     * was never meant for, and it is left alone for the caller to reject.
     * Idempotent: a wrapped value is positive and passes straight through.
     */
    public static function applyOvernightWrap(?float $seconds, mixed $property): ?float
    {
        if (!is_array($property) || !self::isTimeDifferenceField($property)) {
            return $seconds;
        }

        if (($property['negative_behavior'] ?? null) !== self::NEGATIVE_OVERNIGHT) {
            return $seconds;
        }

        if ($seconds === null || !is_finite($seconds)) {
            return $seconds;
        }

        if ($seconds >= 0 || $seconds <= -self::SECONDS_PER_DAY) {
            return $seconds;
        }

        return $seconds + self::SECONDS_PER_DAY;
    }

    /**
     * Whether a template is usable. A template without the `{value}` token
     * would swallow the computed number entirely, so we treat it as absent
     * rather than rendering a sentence with the answer missing — losing the
     * value is a far worse failure than ignoring a half-typed template.
     */
    public static function isValidDisplayTemplate(mixed $template): bool
    {
        return is_string($template)
            && mb_strlen($template) <= self::DISPLAY_TEMPLATE_MAX_LENGTH
            && str_contains($template, self::DISPLAY_TEMPLATE_TOKEN);
    }

    /**
     * Wraps a rendered value in the author's sentence, e.g. `{value}` in
     * "שהיתם אצלנו {value}" becomes "שהיתם אצלנו 3 שעות ו-30 דקות".
     *
     * Applies to rendered *numbers* only. `empty_text` and `negative_text` are
     * already whole sentences the author wrote for those branches, so wrapping
     * them again would double the prose.
     */
    public static function applyDisplayTemplate(mixed $template, string $value): string
    {
        if (!self::isValidDisplayTemplate($template)) {
            return $value;
        }

        return str_replace(self::DISPLAY_TEMPLATE_TOKEN, $value, $template);
    }

    public static function isTimeDifferenceField(mixed $property): bool
    {
        if (!is_array($property)) {
            return false;
        }

        return ($property['type'] ?? null) === 'computed'
            && ($property['mode'] ?? null) === self::MODE_TIME_DIFFERENCE;
    }

    /**
     * Whether a computed field's stored value needs `text()` before a human
     * reads it.
     *
     * True for every time-difference field (seconds are unreadable) and for a
     * number-mode field carrying a display template — otherwise the sentence
     * the author wrote would appear in the form and the submissions table but
     * not in the CSV, the notification email or the PDF, so the same answer
     * would read differently depending on where it is opened.
     *
     * A bare number-mode value is deliberately left alone so exports keep the
     * numeric type they have always had.
     */
    public static function shouldHumanize(mixed $property): bool
    {
        if (!is_array($property)) {
            return false;
        }

        if (self::isTimeDifferenceField($property)) {
            return true;
        }

        return ($property['type'] ?? null) === 'computed'
            && self::isValidDisplayTemplate($property['display_template'] ?? null);
    }

    /**
     * @param  array  $property  The `computed` form property.
     * @param  mixed  $value  The stored value (signed seconds for time-difference fields).
     * @return string The string a human should read.
     */
    public static function text(array $property, mixed $value, ?string $locale = null): string
    {
        $template = $property['display_template'] ?? null;

        if (!self::isTimeDifferenceField($property)) {
            $raw = $value === null ? '' : (string) $value;

            // An empty number-mode value has nothing to wrap: rendering the
            // sentence around a blank would show "סה"כ  ₪" before the
            // respondent has answered.
            return $raw === '' ? '' : self::applyDisplayTemplate($template, $raw);
        }

        $seconds = self::toFiniteNumber($value);
        if ($seconds === null) {
            return is_string($property['empty_text'] ?? null) ? $property['empty_text'] : '';
        }

        if ($seconds < 0) {
            $behavior = in_array($property['negative_behavior'] ?? null, self::NEGATIVE_BEHAVIORS, true)
                ? $property['negative_behavior']
                : self::NEGATIVE_TEXT;

            if ($behavior === self::NEGATIVE_HIDE) {
                return '';
            }

            // The resolver already wrapped a freshly computed value, so this is
            // the catch-up path: a submission stored before the author picked
            // `overnight` still holds the raw negative difference. Values
            // beyond a full day are a dated pair the option was never meant
            // for, and fall back to the explanation rather than rendering a
            // still-negative "wrapped" duration.
            $wrapped = self::applyOvernightWrap($seconds, $property);
            if ($wrapped !== $seconds) {
                $seconds = $wrapped;
            } elseif ($behavior === self::NEGATIVE_TEXT || $behavior === self::NEGATIVE_OVERNIGHT) {
                return is_string($property['negative_text'] ?? null) ? $property['negative_text'] : '';
            }
        }

        $duration = DurationFormatter::format($seconds, [
            'format' => $property['output_format'] ?? null,
            'style' => $property['duration_style'] ?? null,
            'hideZeroUnits' => ($property['hide_zero_units'] ?? true) !== false,
            'locale' => $locale,
        ]) ?? '';

        return $duration === '' ? '' : self::applyDisplayTemplate($template, $duration);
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
