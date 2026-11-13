<?php

namespace App\Service\Studio;

/**
 * A request as the studio reads it, its punctuation made one: the quote
 * marks of any kind around a wording ("…", ״…״, “…”, „…“, «…», '…', ׳…׳)
 * become straight double quotes, a sentence mark caught inside the closing
 * quote («"המוסד לביטוח לאומי?"») goes after it, and the marks a request ends
 * with go. Two requests that differ only so read as one, and are understood
 * and answered as one. Words are never touched: an acronym's gershayim
 * («ת״ז», «ש״ח») and an abbreviation's geresh («מס׳») stay as typed.
 */
final class StudioRequestText
{
    /** Marks that open and close a quoted wording, by family. */
    private const DOUBLE = ['"', '״', '“', '”', '„', '«', '»'];

    private const SINGLE = ["'", '׳', '‘', '’', '‚'];

    /** The letters a Hebrew word may carry in front of a quoted wording: ב"פקס", ל”הביטוח הלאומי”. */
    private const PREFIX = '/^[ובכלמשה]{1,3}$/u';

    /** Sentence marks, Hebrew and Arabic, that end a request or a quoted wording. */
    private const MARKS = '?!.,;:…؟،؛';

    /** The longest quoted wording read as one. */
    private const MAX_QUOTED = 200;

    public static function normalize(string $request): string
    {
        $text = (string) preg_replace('/[\x{200B}-\x{200F}\x{2060}\x{FEFF}\x{202A}-\x{202E}\x{2066}-\x{2069}]/u', '', $request);
        $text = trim((string) preg_replace('/[\s\x{00A0}\x{202F}]+/u', ' ', $text));
        $text = self::quoted($text, self::DOUBLE);
        $text = self::quoted($text, self::SINGLE);

        return trim((string) preg_replace('/[\s' . preg_quote(self::MARKS, '/') . ']+$/u', '', $text));
    }

    /**
     * Every wording quoted with marks of this family, quoted with straight
     * double quotes, the sentence marks inside its closing quote after it.
     *
     * @param  list<string>  $marks
     */
    private static function quoted(string $text, array $marks): string
    {
        $chars = mb_str_split($text);
        $count = count($chars);
        $out = '';

        for ($i = 0; $i < $count; $i++) {
            $close = in_array($chars[$i], $marks, true) && self::opens($chars, $i, $marks) ? self::closing($chars, $i, $marks) : null;
            if ($close === null) {
                $out .= $chars[$i];

                continue;
            }

            $inner = trim(implode('', array_slice($chars, $i + 1, $close - $i - 1)));
            $words = (string) preg_replace('/[\s' . preg_quote(self::MARKS, '/') . ']+$/u', '', $inner);
            if ($words === '') {
                $out .= $chars[$i];

                continue;
            }
            $out .= '"' . $words . '"' . preg_replace('/\s+/u', '', mb_substr($inner, mb_strlen($words)));
            $i = $close;
        }

        return $out;
    }

    /**
     * Whether the mark at `$i` opens a quoted wording: at the start of a word,
     * or after the prefix letters a word carries ("ב", "ול"); never inside an
     * acronym («ש״ח»: one letter, then the word ends).
     *
     * @param  list<string>  $chars
     * @param  list<string>  $marks
     */
    private static function opens(array $chars, int $i, array $marks): bool
    {
        $next = $chars[$i + 1] ?? null;
        if ($next === null || $next === ' ' || in_array($next, $marks, true)) {
            return false;
        }

        $prefix = '';
        for ($j = $i - 1; $j >= 0 && self::isLetter($chars[$j]); $j--) {
            $prefix = $chars[$j] . $prefix;
        }
        if ($j >= 0 && self::isDigit($chars[$j])) {
            return false;
        }
        if ($prefix === '') {
            return true;
        }
        if (preg_match(self::PREFIX, $prefix) !== 1) {
            return false;
        }

        // «ש״ח», «מ״ר»: an acronym's last letter, not a wording.
        $run = 0;
        for ($k = $i + 1; $k < count($chars) && self::isLetter($chars[$k]); $k++) {
            $run++;
        }

        return $run !== 1 || in_array($chars[$i + 2] ?? '', $marks, true);
    }

    /**
     * The mark that closes the wording opened at `$i`: one of its family at
     * the end of a word, not an acronym's inside one («"ת״ז של המבקש"»).
     *
     * @param  list<string>  $chars
     * @param  list<string>  $marks
     */
    private static function closing(array $chars, int $i, array $marks): ?int
    {
        $limit = min(count($chars), $i + self::MAX_QUOTED + 2);
        for ($k = $i + 2; $k < $limit; $k++) {
            if (! in_array($chars[$k], $marks, true) || $chars[$k - 1] === ' ') {
                continue;
            }
            $after = $chars[$k + 1] ?? null;
            if ($after === null || ! (self::isLetter($after) || self::isDigit($after))) {
                return $k;
            }
        }

        return null;
    }

    private static function isLetter(string $char): bool
    {
        return preg_match('/^\p{L}$/u', $char) === 1;
    }

    private static function isDigit(string $char): bool
    {
        return preg_match('/^\p{N}$/u', $char) === 1;
    }
}
