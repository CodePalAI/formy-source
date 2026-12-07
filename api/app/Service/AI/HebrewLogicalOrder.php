<?php

namespace App\Service\AI;

/**
 * Puts Hebrew that was read off a page back into the order it is stored in.
 *
 * A scan is transcribed by looking at it, and what a page shows is Hebrew that
 * the Unicode Bidi Algorithm has already reordered and mirrored for display.
 * The model reads the words in reading order - right to left - and gets them
 * right, but it copies two things as *drawn* rather than as *stored*:
 *
 *  - **Brackets.** Rule L4 depicts a bracket with its mirrored glyph whenever
 *    its resolved direction is R. The character that opens a parenthetical in
 *    Hebrew is still `(`, but it is painted as `)`. Transcribing the shape
 *    yields `הנני)נו(` where the document says `הנני(נו)` - and storing that
 *    reversed string makes the form render the brackets genuinely inside out,
 *    because the display mirror is then applied to an already-mirrored pair.
 *
 *  - **List markers.** A digit is an LTR island inside an RTL line, so `1.`
 *    is painted with the full stop to the *left* of the digit. Read left to
 *    right that looks like `.1`, and a form field labelled `.2` is what the
 *    author sees.
 *
 * Both repairs are gated: brackets are only flipped when mirroring the whole
 * family turns an impossible sequence into a properly nested one, and a full
 * stop is only moved when it sits at a word boundary in front of a short run of
 * digits. Anything this cannot prove is left exactly as transcribed - a legal
 * document is not a good place to guess, and the artefacts here are mechanical
 * enough to recognise without guessing.
 */
final class HebrewLogicalOrder
{
    /**
     * Bracket families that Unicode marks Bidi_Mirrored, so these are the ones
     * a page can show reversed. `<` and `>` are deliberately absent: they are
     * mirrored too, but in practice they arrive as comparison operators and
     * markup rather than as a pair to be balanced.
     *
     * @var array<int, array{0: string, 1: string}>
     */
    private const MIRRORED_PAIRS = [
        ['(', ')'],
        ['[', ']'],
        ['{', '}'],
    ];

    /**
     * Directional formatting characters. Nothing on a scanned page can produce
     * one, so any that appear were invented by the model trying to pin down an
     * order it thought was ambiguous. They would ride into a form label as
     * invisible characters that break search, export and diffing.
     */
    private const DIRECTIONAL_MARKS = '/[\x{200E}\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}]/u';

    public static function repair(?string $text): string
    {
        $value = (string) $text;

        if ($value === '' || ! self::isFromAHebrewPage($value)) {
            return $value;
        }

        $value = preg_replace(self::DIRECTIONAL_MARKS, '', $value) ?? $value;

        foreach (self::MIRRORED_PAIRS as [$open, $close]) {
            $value = self::unmirror($value, $open, $close);
        }

        return self::restoreListMarkers($value);
    }

    /**
     * Whether a string could carry a display-order artefact.
     *
     * Hebrew is the obvious case. Punctuation and digits on their own are the
     * one that was missed: a numbered clause is transcribed as the bare label
     * `.2`, which has no Hebrew in it to recognise and is still the artefact.
     * It takes the direction of the page it was read from, so it is repaired
     * with the rest of the page.
     *
     * A string with Latin letters and no Hebrew is left out. That is a read of
     * a document in another language - or a field `type` such as `nf-text` -
     * and neither was ever mirrored for display.
     */
    private static function isFromAHebrewPage(string $value): bool
    {
        return (bool) preg_match('/\p{Hebrew}/u', $value)
            || ! preg_match('/\p{L}/u', $value);
    }

    /**
     * Repairs every string in a read document.
     *
     * A blanket walk rather than a list of keys: everything the read schema
     * carries is either prose meant for a human or an ASCII enum that
     * {@see self::isFromAHebrewPage()} skips, so naming the keys would only be
     * a second list to keep in step with the schema.
     */
    public static function repairAll(array $document): array
    {
        foreach ($document as $key => $value) {
            if (is_array($value)) {
                $document[$key] = self::repairAll($value);
            } elseif (is_string($value)) {
                $document[$key] = self::repair($value);
            }
        }

        return $document;
    }

    /**
     * Flips one bracket family, but only when that is the only reading that
     * makes sense of it.
     *
     * `הנני)נו( מסכים )מים(` cannot nest as written and nests perfectly when
     * mirrored, so it was transcribed by shape. `(א) (ב)` already nests and is
     * left alone. A string that nests neither way - one stray `)` closing a
     * list item, say - is not understood, so it is not touched.
     */
    private static function unmirror(string $text, string $open, string $close): string
    {
        $family = preg_quote($open . $close, '/');
        $sequence = preg_replace('/[^' . $family . ']/u', '', $text) ?? '';

        if ($sequence === '' || self::nests($sequence, $open)) {
            return $text;
        }

        $swap = [$open => $close, $close => $open];

        return self::nests(strtr($sequence, $swap), $open)
            ? strtr($text, $swap)
            : $text;
    }

    private static function nests(string $brackets, string $open): bool
    {
        $depth = 0;

        foreach (str_split($brackets) as $bracket) {
            $depth += $bracket === $open ? 1 : -1;

            if ($depth < 0) {
                return false;
            }
        }

        return $depth === 0;
    }

    /**
     * Moves a numbered item's full stop back behind its digits.
     *
     * Narrow on both sides on purpose. The digits must open a word - so `0.5`
     * and `v1.2` keep their decimal point - and must close one, so a full stop
     * that genuinely precedes a number in running text is left where it is.
     * Three digits is more than any clause numbering needs and short enough not
     * to reach into a year or an ID number.
     */
    private static function restoreListMarkers(string $text): string
    {
        return preg_replace(
            '/(^|[\s\[\](){}:;,])\.(\d{1,3})(?=$|[\s\p{Hebrew}])/u',
            '$1$2.',
            $text
        ) ?? $text;
    }
}
