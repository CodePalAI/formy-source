<?php

namespace App\Service\Studio;

/**
 * Arabic matched as the docs-engine matches it (`app/arabic.py`, morphology
 * `ar_proclitics`), so a question's count is the count a change will find.
 * The engine's shared vectors (services/docs-engine/tests/fixtures/
 * arabic-vectors.json) are this class's tests too.
 *
 * A text is folded for matching only, one character at a time, with a map
 * back to the text, so what is shown of a match is the form's own text:
 *
 * - presentation forms (U+FB50–U+FDFF, U+FE70–U+FEFF; 53 of BTL's 134
 *   Arabic PDFs store their Arabic so) by NFKC (ﻣﺆﺳﺴﺔ → مؤسسة);
 * - harakat and other marks (shadda, sukun, tanwin, the dagger alef,
 *   Quranic marks), tatweel and bidi format characters dropped;
 * - alef and hamza forms unified: أ إ آ ٱ → ا, ؤ → و, ئ → ي, and ى → ي.
 *
 * A phrase's words may be split by one space each (a PDF's extraction:
 * «مؤ سسة», «الوطن ي»), and any spacing, one line break included, may stand
 * between them. Its first word may carry a conjunction و or ف, then a
 * preposition ب, ل or ك; before the article, ل fuses with it («للتأمين»).
 */
final class StudioArabic
{
    /** The engine's morphology for an Arabic phrase. */
    public const MORPHOLOGY = 'ar_proclitics';

    /** What a word is made of: a match never starts or ends inside one. */
    private const LETTERS = '\x{0621}-\x{064A}\x{066E}-\x{06D3}\x{06FA}-\x{06FF}';

    /** Arabic, in either encoding (U+FEFF, a byte order mark, is not). */
    private const SCRIPT = '/[\x{0600}-\x{06FF}\x{FB50}-\x{FDFF}\x{FE70}-\x{FEFC}]/u';

    private const PRESENTATION = '/[\x{FB50}-\x{FDFF}\x{FE70}-\x{FEFF}]/u';

    /** Marks, tatweel, and the bidi format characters. */
    private const DROPPED = '/[\x{0610}-\x{061A}\x{064B}-\x{065F}\x{0670}\x{06D6}-\x{06ED}\x{0640}\x{061C}\x{200C}-\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}]/u';

    private const UNIFY = ['أ' => 'ا', 'إ' => 'ا', 'آ' => 'ا', 'ٱ' => 'ا', 'ؤ' => 'و', 'ئ' => 'ي', 'ى' => 'ي'];

    /** One optional space inside a word: an extraction's split. */
    private const IN_WORD = '[ \t\x{00A0}]?';

    /** Between words: any spacing, one line break included. */
    private const GAP = '(?:[ \t\x{00A0}]*\n?[ \t\x{00A0}]*)';

    private const ARTICLE = 'ال';

    /** Whether a text has Arabic in it, in either encoding. */
    public static function has(string $text): bool
    {
        return preg_match(self::SCRIPT, $text) === 1;
    }

    /** Whether a phrase is said in Arabic: as the engine tells it, any Arabic in it. */
    public static function isArabic(string $phrase): bool
    {
        return self::has($phrase);
    }

    /** "ar", "he" or "other": the script of a phrase or of a matched text. */
    public static function languageOf(string $text): string
    {
        return match (true) {
            self::has($text) => 'ar',
            preg_match('/[\x{0590}-\x{05FF}]/u', $text) === 1 => 'he',
            default => 'other',
        };
    }

    /** A text as its Arabic is matched. */
    public static function fold(string $text): string
    {
        $text = preg_replace_callback(self::PRESENTATION, static fn (array $char) => self::compatible($char[0]), $text) ?? $text;

        return strtr(preg_replace(self::DROPPED, '', $text) ?? $text, self::UNIFY);
    }

    /**
     * A text's Arabic in its standard letters, as a person types it: the
     * presentation forms a PDF stores it in (ﻣﺆﺳﺴﺔ, «وزارة اﻟﺪﻓﺎع») by NFKC,
     * every other character as it is - its spelling, hamza and marks
     * included, which only {@see fold()} sets aside, for matching.
     */
    public static function standard(string $text): string
    {
        return preg_replace_callback(self::PRESENTATION, static fn (array $char) => self::compatible($char[0]), $text) ?? $text;
    }

    /**
     * A regex over folded text ({@see fold()}) for an Arabic phrase, with the
     * named groups `conj`, `prep` and `lam` (ل fused with the article).
     */
    public static function phraseRegex(string $phrase): string
    {
        $words = self::words(self::fold(implode(' ', self::words($phrase))));
        if ($words === []) {
            return '/(?!)/u';
        }

        $first = array_shift($words);
        $tail = implode('', array_map(static fn (string $word) => self::GAP . self::word($word), $words));
        $head = str_starts_with($first, self::ARTICLE) && mb_strlen($first) > 2
            ? '(?:(?P<conj>[وف])?(?:(?P<prep>[بك])?' . self::word(self::ARTICLE) . '|(?P<lam>ل)' . self::IN_WORD . 'ل)' . self::IN_WORD . self::word(mb_substr($first, 2)) . ')'
            : '(?:(?P<conj>[وف])?(?P<prep>[بلك])?' . self::word($first) . ')';

        return '/(?<![' . self::LETTERS . '])' . $head . $tail . '(?![' . self::LETTERS . '])/u';
    }

    /**
     * Every occurrence of an Arabic phrase in a text: its span of the text's
     * own bytes (the marks on its last letter with it), and the proclitics
     * it was found with.
     *
     * @return list<array{start: int, end: int, text: string, conj: string, prep: string, fused: bool}>
     */
    public static function find(string $text, string $phrase): array
    {
        if (! self::has($text)) {
            return [];
        }

        // Most texts a question reads never say the phrase. Asking the folded
        // copy first costs one copy of the text; the map back to it is drawn
        // only for a text that has something to show.
        $regex = self::phraseRegex($phrase);
        if (preg_match($regex, self::fold($text)) !== 1) {
            return [];
        }

        [$folded, $map] = self::mapped($text);
        if (! preg_match_all($regex, $folded, $found, PREG_SET_ORDER | PREG_OFFSET_CAPTURE | PREG_UNMATCHED_AS_NULL)) {
            return [];
        }

        $out = [];
        foreach ($found as $match) {
            [$start, $end] = self::spanOf($text, $map, $match[0][1], $match[0][1] + strlen((string) $match[0][0]));
            $lam = ($match['lam'][0] ?? null) !== null;
            $out[] = [
                'start' => $start,
                'end' => $end,
                'text' => substr($text, $start, $end - $start),
                'conj' => (string) ($match['conj'][0] ?? ''),
                'prep' => (string) ($match['prep'][0] ?? '') !== '' ? (string) $match['prep'][0] : ($lam ? 'ل' : ''),
                'fused' => $lam,
            ];
        }

        return $out;
    }

    /**
     * Spans of a text's folded copy as spans of the text itself.
     *
     * @param  list<array{0: int, 1: int}>  $spans  byte offsets in fold($text)
     * @return list<array{0: int, 1: int}>
     */
    public static function sourceSpans(string $text, array $spans): array
    {
        if ($spans === []) {
            return [];
        }
        [, $map] = self::mapped($text);

        return array_map(static fn (array $span) => self::spanOf($text, $map, $span[0], $span[1]), $spans);
    }

    /**
     * A replacement as one occurrence takes it: with the proclitics it was
     * found with, ل fused with an article («لمؤسسة …» → «للتأمين …»).
     *
     * @param  array{conj?: string, prep?: string}  $match  none on a match counted before R4
     */
    public static function inflect(array $match, string $replace): string
    {
        $replace = implode(' ', self::words($replace));
        if ($replace === '') {
            return '';
        }
        $conj = (string) ($match['conj'] ?? '');
        $prep = (string) ($match['prep'] ?? '');
        if ($prep === 'ل' && str_starts_with($replace, self::ARTICLE)) {
            return $conj . 'لل' . mb_substr($replace, 2);
        }

        return $conj . $prep . $replace;
    }

    /** A text's Arabic as it is printed: presentation forms as the letters they show, its hamza and marks kept, its spacing one space. */
    public static function asPrinted(string $text): string
    {
        return implode(' ', self::words(preg_replace_callback(self::PRESENTATION, static fn (array $char) => self::compatible($char[0]), $text) ?? $text));
    }

    /**
     * A replacement with each of its words the matched text also has (the
     * same once folded) written as the matched text writes it, as the
     * engine writes a rename (`arabic.respell`): a form keeps its own
     * spelling of the words it keeps, its hamza and its marks. «الإدارة
     * العامة» over «مكتب الادارة العامة» is «الادارة العامة».
     */
    public static function respell(string $replace, string $matched): string
    {
        $printed = self::words(self::asPrinted($matched));
        $out = [];
        foreach (self::words($replace) as $word) {
            $folded = self::fold($word);
            $same = array_values(array_filter($printed, static fn (string $source) => self::fold($source) === $folded));
            $out[] = $same[0] ?? $word;
        }

        return implode(' ', $out);
    }

    /**
     * The folded text and, for each of its bytes, the byte offset in the text
     * of the character it comes from, packed four bytes an entry.
     *
     * Kept as PHP arrays - one per character, an integer per folded byte - a
     * text cost some 150 bytes of memory for each of its own: 900 KB of
     * extracted Arabic took 141 MB, past the API's 128 MB, and the chat turn
     * reading it died (FORMY-PHP-52).
     *
     * @return array{0: string, 1: string}
     */
    private static function mapped(string $text): array
    {
        $map = '';
        $folded = preg_replace_callback('/./su', static function (array $char) use (&$map): string {
            $fold = self::foldChar($char[0][0]);
            if ($fold !== '') {
                $map .= str_repeat(pack('V', $char[0][1]), strlen($fold));
            }

            return $fold;
        }, $text, flags: PREG_OFFSET_CAPTURE);

        return [$folded ?? '', $map];
    }

    /**
     * A span of the folded text as a span of the text's own bytes.
     *
     * @return array{0: int, 1: int}
     */
    private static function spanOf(string $text, string $map, int $start, int $end): array
    {
        $first = self::sourceAt($map, $start) ?? 0;
        $last = self::sourceAt($map, max($start, $end - 1)) ?? $first;
        // The marks on the last letter go with it.
        for ($next = $last + self::charLength($text, $last); $next < strlen($text); $next += self::charLength($text, $next)) {
            $char = substr($text, $next, self::charLength($text, $next));
            if (self::foldChar($char) !== '' || preg_match('/^\s$/u', $char) === 1) {
                break;
            }
            $last = $next;
        }

        return [$first, $last + self::charLength($text, $last)];
    }

    /** The byte offset in the text behind a byte of its folded copy. */
    private static function sourceAt(string $map, int $byte): ?int
    {
        return $byte >= 0 && ($byte + 1) * 4 <= strlen($map) ? unpack('V', $map, $byte * 4)[1] : null;
    }

    /** The length of the UTF-8 character that starts at a byte of the text. */
    private static function charLength(string $text, int $at): int
    {
        if (! isset($text[$at])) {
            return 0;
        }
        $lead = ord($text[$at]);

        return match (true) {
            $lead >= 0xF0 => 4,
            $lead >= 0xE0 => 3,
            $lead >= 0xC0 => 2,
            default => 1,
        };
    }

    private static function foldChar(string $char): string
    {
        static $known = [];

        return $known[$char] ??= strtr(
            (string) preg_replace(self::DROPPED, '', preg_match(self::PRESENTATION, $char) === 1 ? self::compatible($char) : $char),
            self::UNIFY,
        );
    }

    private static function compatible(string $char): string
    {
        static $known = [];

        return $known[$char] ??= (\Normalizer::normalize($char, \Normalizer::FORM_KC) ?: $char);
    }

    private static function word(string $word): string
    {
        return implode(self::IN_WORD, array_map(static fn (string $char) => preg_quote($char, '/'), mb_str_split($word)));
    }

    /**
     * @return list<string>
     */
    private static function words(string $text): array
    {
        return preg_split('/\s+/u', trim($text), -1, PREG_SPLIT_NO_EMPTY) ?: [];
    }
}
