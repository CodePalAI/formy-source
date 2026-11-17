<?php

namespace App\Service\AI\FormChat;

use App\Service\AI\AiRichText;

/**
 * Turns one value from a chat answer into a value the form can hold, or refuses
 * it.
 *
 * Shared by the settings editor and the notification editor because they hold
 * the same opinions about the same kinds of value, and holding them twice is
 * how the two would come to disagree. The rule that actually matters here is
 * the one for `rich`: its length is measured over the visible text rather than
 * the markup, because that is the number the editor's own counter shows the
 * author while they type. Measured over the HTML instead, a thank-you page and
 * a notification body that both read as three lines would be accepted in one
 * place and refused in the other.
 *
 * Nothing is coerced into range. A colour quietly rounded to the nearest legal
 * value, or a subject line silently truncated, is a change the owner did not
 * ask for and will not think to look for.
 */
final class FormChatValueCoercer
{
    /**
     * A text setting is cleared by sending an empty string, and a numeric one
     * by sending zero.
     *
     * `null` cannot carry that meaning. OpenAI's strict mode requires every
     * property of every object to be present, so the model has to send all of
     * an action's settings on every use and needs some value that means "leave
     * this alone" — `null` is that value, and it can only be one of the two.
     * Leaving a setting untouched is the overwhelmingly common case, so it gets
     * the natural spelling.
     */
    public const CLEAR_TEXT = '';

    public const CLEAR_NUMBER = 0;

    /**
     * Validate one value against its descriptor.
     *
     * Returns `false` for a refusal, or a single-element list holding the
     * resolved value — which may itself legitimately be `null`, `false` or an
     * empty string, none of which a bare return value could distinguish from a
     * refusal.
     *
     * @return array{0: mixed}|false
     */
    public static function coerce(mixed $value, array $descriptor): array|false
    {
        return match ($descriptor['kind']) {
            'bool' => is_bool($value) ? [$value] : false,
            'enum' => is_string($value) && in_array($value, $descriptor['values'], true) ? [$value] : false,
            'color' => self::coerceColor($value),
            'int' => self::coerceInt($value, $descriptor),
            'url' => self::coerceUrl($value, $descriptor),
            'text', 'rich' => self::coerceText($value, $descriptor),
            default => false,
        };
    }

    /**
     * A six-digit hex colour, normalised to lower case with its hash.
     *
     * Three-digit shorthand is expanded rather than refused: it is valid CSS
     * and a model asked for "#fff" has not made a mistake, but the stored value
     * is read by a colour picker that expects the long form.
     */
    public static function coerceColor(mixed $value): array|false
    {
        if (! is_string($value)) {
            return false;
        }

        $hex = ltrim(trim($value), '#');

        if (preg_match('/^[0-9a-fA-F]{3}$/', $hex) === 1) {
            $hex = $hex[0] . $hex[0] . $hex[1] . $hex[1] . $hex[2] . $hex[2];
        }

        return preg_match('/^[0-9a-fA-F]{6}$/', $hex) === 1
            ? ['#' . strtolower($hex)]
            : false;
    }

    public static function coerceInt(mixed $value, array $descriptor): array|false
    {
        if (is_bool($value) || ! is_numeric($value) || (int) $value != $value) {
            return false;
        }

        $number = (int) $value;

        if ($number === self::CLEAR_NUMBER && ($descriptor['nullable'] ?? false)) {
            return [null];
        }

        return $number >= ($descriptor['min'] ?? PHP_INT_MIN) && $number <= ($descriptor['max'] ?? PHP_INT_MAX)
            ? [$number]
            : false;
    }

    /**
     * An absolute http(s) address, or nothing.
     *
     * Relative paths and other schemes are refused rather than repaired. This
     * value becomes a link a respondent is sent to after submitting, and a
     * `javascript:` or `data:` target reaching the form would be the assistant
     * placing something executable on the owner's page.
     */
    public static function coerceUrl(mixed $value, array $descriptor): array|false
    {
        if (! is_string($value)) {
            return false;
        }

        $url = trim($value);

        if ($url === self::CLEAR_TEXT) {
            return ($descriptor['nullable'] ?? false) ? [null] : false;
        }

        if (mb_strlen($url) > ($descriptor['max'] ?? 2_000)) {
            return false;
        }

        $scheme = strtolower((string) parse_url($url, PHP_URL_SCHEME));

        return in_array($scheme, ['http', 'https'], true) && filter_var($url, FILTER_VALIDATE_URL) !== false
            ? [$url]
            : false;
    }

    /**
     * Text, held to the length the save path holds it to.
     *
     * A `rich` value carries HTML, and its limit is counted over the visible
     * text: the editor's own counter shows the author that number while they
     * type, and a limit measured over the markup would refuse a page that reads
     * well inside the number they were shown.
     */
    public static function coerceText(mixed $value, array $descriptor): array|false
    {
        if (! is_string($value)) {
            return false;
        }

        $text = $descriptor['kind'] === 'rich'
            ? AiRichText::toHtml(trim($value))
            : trim($value);

        if ($text === self::CLEAR_TEXT) {
            return ($descriptor['nullable'] ?? false) ? [null] : false;
        }

        return mb_strlen(self::visibleText($text, $descriptor['kind'])) <= ($descriptor['max'] ?? 255)
            ? [$text]
            : false;
    }

    /** What a length limit is counted over, for one kind of text. */
    public static function visibleText(string $text, string $kind): string
    {
        return $kind === 'rich'
            ? trim(html_entity_decode(strip_tags($text), ENT_QUOTES | ENT_HTML5, 'UTF-8'))
            : $text;
    }
}
