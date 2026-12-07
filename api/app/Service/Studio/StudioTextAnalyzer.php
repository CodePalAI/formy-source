<?php

namespace App\Service\Studio;

/**
 * Reading Hebrew form text without the engine: health signals and variant
 * counts, from the text the engine extracted at inspection.
 *
 * Two jobs, both deliberately small:
 *
 *  - Fill any health signal the engine's inspection did not report, so the
 *    library's KPI strip is never blank because one key was missing.
 *  - Count how a term actually appears across a selection — every prefix
 *    chain, across line breaks — so the plan compiler and the plan screen
 *    can show real variants with real numbers in well under a second, even
 *    for the whole library.
 *
 * The prefix grammar mirrors the engine's (`services/docs-engine/app/morph.py`):
 * ו? (כש|ש)? (מה|לה|בה|כה|ה|מ|ב|ל|כ)? attached to the head noun. It is used
 * here for counting only; the engine alone decides what a replacement says.
 */
class StudioTextAnalyzer
{
    private const HEB = '\x{05D0}-\x{05EA}';

    private const MARKS = '\x{0591}-\x{05C7}';

    /** One gap between words: any run of spaces, including one line break. */
    private const GAP = '[\s\x{00A0}\x{200B}-\x{200F}\x{202F}\x{2060}]+';

    private const PREFIX = '(?<prefix>ו?(?:כש|ש)?(?:מה|לה|בה|כה|ה|מ|ב|ל|כ)?)';

    /** The organisation's statutory name in every spelling the corpus uses. */
    private const OLD_NAME_HEAD = 'מוסד' . self::GAP . 'ל?בי?טוח' . self::GAP . 'ה?לאומי';

    private const ARABIC_OLD_NAME = 'مؤسسة' . self::GAP . 'التأمين' . self::GAP . 'الوطني';

    /** Spellings worth accepting for words the corpus writes both ways. */
    private const SPELLINGS = [
        'ביטוח' => 'בי?טוח',
        'בטוח' => 'בי?טוח',
        'וואטסאפ' => '(?:וו?א?טסא?פ|ווצאפ)',
        'ווטסאפ' => '(?:וו?א?טסא?פ|ווצאפ)',
    ];

    /**
     * Health signals readable from text alone.
     *
     * @return array<string, mixed>
     */
    public function health(string $text): array
    {
        $variants = [];
        $crossLine = 0;

        if (preg_match_all($this->wrap(self::OLD_NAME_HEAD), $text, $matches, PREG_SET_ORDER) !== false) {
            foreach ($matches as $match) {
                $variant = $match['prefix'] . 'מוסד';
                $variants[$variant] = ($variants[$variant] ?? 0) + 1;
                if (str_contains($match[0], "\n")) {
                    $crossLine++;
                }
            }
        }

        arsort($variants);

        $shortRefs = preg_match_all(
            '/(?<![' . self::HEB . self::MARKS . '\w])ו?(?:ש)?(?:מה|ה|ב|ל|כ)מוסד(?![' . self::HEB . self::MARKS . '\w])(?!' . self::GAP . 'ל?בי?טוח)/u',
            $text,
        ) ?: 0;

        $years = $this->years($text);

        return [
            'old_name' => [
                'total' => array_sum($variants),
                'variants' => $variants,
                'short_refs' => $shortRefs,
            ],
            'cross_line_hits' => $crossLine,
            'fax' => preg_match_all('/פקס|פקסימיליה|\bfax\b/iu', $text) ?: 0,
            'whatsapp' => preg_match_all('/וו?א?טסא?פ|ווצאפ|\bwhats\s?app\b/iu', $text) ?: 0,
            'has_gender_note' => preg_match('/בלשון\s+זכר/u', $text) === 1,
            'arabic_old_name' => preg_match_all('/' . self::ARABIC_OLD_NAME . '/u', $text) ?: 0,
            'latest_year' => $years === [] ? null : max($years),
        ];
    }

    public function language(string $text): ?string
    {
        $hebrew = preg_match_all('/[' . self::HEB . ']/u', $text) ?: 0;
        // Arabic as PDFs print it, too: their text is often the presentation
        // forms (U+FB50–U+FEFF), not the base letters.
        $arabic = preg_match_all('/[\x{0600}-\x{06FF}\x{0750}-\x{077F}\x{FB50}-\x{FDFF}\x{FE70}-\x{FEFF}]/u', $text) ?: 0;
        $latin = preg_match_all('/[A-Za-z]/', $text) ?: 0;

        if ($hebrew + $arabic + $latin < 20) {
            return null;
        }

        // A bilingual form: in the BTL library every form with Arabic has it
        // as a full second language (15%+ of its letters), and the others
        // have none at all.
        if ($hebrew > 0 && $arabic > 0 && min($hebrew, $arabic) >= 0.1 * ($hebrew + $arabic)) {
            return 'mixed';
        }

        if ($hebrew >= $arabic && $hebrew >= $latin * 0.5) {
            return 'he';
        }

        return $arabic > $latin ? 'ar' : 'other';
    }

    /** "972" from "בל/972 (04.2026)", in either order around the slash. */
    public function formCode(string $text): ?string
    {
        $codes = [];

        if (preg_match_all('/בל\s*\/\s*(\d{1,5}[' . self::HEB . ']?)(?!\d)/u', $text, $matches)) {
            $codes = array_merge($codes, $matches[1]);
        }
        if (preg_match_all('/(?<![\d.])(\d{2,5})[ \t]*\/[ \t]*בל(?![' . self::HEB . '])/u', $text, $matches)) {
            $codes = array_merge($codes, $matches[1]);
        }

        if ($codes === []) {
            return null;
        }

        $counts = array_count_values($codes);
        arsort($counts);

        return (string) array_key_first($counts);
    }

    /** "04.2026" from a "(04.2026)" stamp. */
    public function versionLabel(string $text): ?string
    {
        if (! preg_match('/\((\d{1,2})[.\/](\d{4})\)/u', $text, $match)) {
            return null;
        }

        $month = (int) $match[1];
        $year = (int) $match[2];

        if ($month < 1 || $month > 12 || $year < 1990 || $year > 2100) {
            return null;
        }

        return sprintf('%02d.%d', $month, $year);
    }

    public static function yearOf(?string $versionLabel): ?int
    {
        if ($versionLabel === null || ! preg_match('/(\d{4})\s*$/', $versionLabel, $match)) {
            return null;
        }

        return (int) $match[1];
    }

    /**
     * How each term appears across a set of texts.
     *
     * Longer terms are counted first and claim their spans, so "המוסד" is
     * reported only where it stands alone and not again inside every
     * "המוסד לביטוח לאומי" already counted under the full name. With
     * `$keepOrder` the caller's order decides who claims first instead —
     * exceptions before names, names before ambiguous patterns.
     *
     * @param  array<string, string>  $texts  document id => text
     * @param  list<string>  $terms
     * @return list<array{term: string, total: int, documents: int, document_ids: list<string>, variants: list<array{text: string, count: int, documents: int, document_ids: list<string>, cross_line: int, samples: list<array{document_id: string, context: string}>}>}>
     */
    public function concordance(array $texts, array $terms, int $samplesPerVariant = 3, bool $keepOrder = false): array
    {
        $terms = array_values(array_unique(array_filter(array_map([self::class, 'canonical'], $terms))));
        if (! $keepOrder) {
            usort($terms, static fn (string $a, string $b) => mb_strlen($b) <=> mb_strlen($a));
        }

        $claimed = [];
        $result = [];

        foreach ($terms as $term) {
            $regex = $this->termRegex($term);
            $variants = [];

            foreach ($texts as $documentId => $text) {
                if (! is_string($text) || $text === '' || ! preg_match_all($regex, $text, $matches, PREG_SET_ORDER | PREG_OFFSET_CAPTURE)) {
                    continue;
                }

                foreach ($matches as $match) {
                    [$surfaceRaw, $offset] = $match[0];
                    $end = $offset + strlen($surfaceRaw);

                    if ($this->overlaps($claimed[$documentId] ?? [], $offset, $end)) {
                        continue;
                    }
                    $claimed[$documentId][] = [$offset, $end];

                    $surface = self::canonical($surfaceRaw);
                    $variant = &$variants[$surface];
                    $variant ??= ['text' => $surface, 'count' => 0, 'documents' => [], 'cross_line' => 0, 'samples' => []];
                    $variant['count']++;
                    $variant['documents'][(string) $documentId] = true;
                    if (str_contains($surfaceRaw, "\n")) {
                        $variant['cross_line']++;
                    }
                    if (count($variant['samples']) < $samplesPerVariant && ! isset($variant['sampled'][(string) $documentId])) {
                        $variant['samples'][] = [
                            'document_id' => (string) $documentId,
                            'context' => $this->context($text, $offset, $end),
                        ];
                        $variant['sampled'][(string) $documentId] = true;
                    }
                    unset($variant);
                }
            }

            if ($variants === []) {
                continue;
            }

            $rows = array_values(array_map(static fn (array $variant) => [
                'text' => $variant['text'],
                'count' => $variant['count'],
                'documents' => count($variant['documents']),
                'document_ids' => array_map('strval', array_keys($variant['documents'])),
                'cross_line' => $variant['cross_line'],
                'samples' => $variant['samples'],
            ], $variants));
            usort($rows, static fn (array $a, array $b) => $b['count'] <=> $a['count']);

            $documents = [];
            foreach ($variants as $variant) {
                $documents += $variant['documents'];
            }

            $result[] = [
                'term' => $term,
                'total' => array_sum(array_column($rows, 'count')),
                'documents' => count($documents),
                'document_ids' => array_map('strval', array_keys($documents)),
                'variants' => $rows,
            ];
        }

        return $result;
    }

    /**
     * Every match of a term in one text, in reading order, with byte offsets.
     *
     * @return list<array{start: int, end: int, prefix: string, text: string}>
     */
    public function matches(string $text, string $term): array
    {
        if ($text === '' || ! preg_match_all($this->termRegex($term), $text, $found, PREG_SET_ORDER | PREG_OFFSET_CAPTURE)) {
            return [];
        }

        return array_map(static fn (array $match) => [
            'start' => $match[0][1],
            'end' => $match[0][1] + strlen($match[0][0]),
            'prefix' => (string) ($match['prefix'][0] ?? ''),
            'text' => $match[0][0],
        ], $found);
    }

    /**
     * Up to `$words` words either side of a match, for a person or a model
     * to judge it by, plus the page it sits on when the text marks pages
     * with form feeds.
     *
     * @return array{before: string, match: string, after: string, page: ?int}
     */
    public function contextWords(string $text, int $start, int $end, int $words = 12): array
    {
        $before = mb_scrub(substr($text, max(0, $start - 400), min(400, $start)));
        $after = mb_scrub(substr($text, $end, 400));

        $beforeWords = preg_split('/\s+/u', self::canonical(str_replace("\f", ' ', $before))) ?: [];
        $afterWords = preg_split('/\s+/u', self::canonical(str_replace("\f", ' ', $after))) ?: [];

        return [
            'before' => implode(' ', array_slice(array_filter($beforeWords, 'strlen'), -$words)),
            'match' => self::canonical(substr($text, $start, $end - $start)),
            'after' => implode(' ', array_slice(array_filter($afterWords, 'strlen'), 0, $words)),
            'page' => str_contains($text, "\f") ? substr_count(substr($text, 0, $start), "\f") + 1 : null,
        ];
    }

    /**
     * The sentence a match sits in: back to the previous full stop (or
     * question mark, semicolon, blank line or page break) and on to the next.
     * A wrapped line is not a boundary — forms break sentences across lines.
     */
    public function sentence(string $text, int $start, int $end): string
    {
        $before = substr($text, max(0, $start - 600), min(600, $start));
        $after = substr($text, $end, 600);
        $boundary = '/(?:[.!?;]\s|\n\s*\n|\f)/u';

        $parts = preg_split($boundary, $before) ?: [''];
        $head = (string) end($parts);
        $tail = (string) ((preg_split($boundary, $after, 2) ?: [''])[0]);

        return self::canonical(mb_scrub($head) . substr($text, $start, $end - $start) . mb_scrub($tail));
    }

    /** Does this term occur anywhere in these texts? Cheap probe for term extraction. */
    public function occurs(array $texts, string $term): bool
    {
        $regex = $this->termRegex($term);

        foreach ($texts as $text) {
            if (is_string($text) && $text !== '' && preg_match($regex, $text) === 1) {
                return true;
            }
        }

        return false;
    }

    public static function canonical(string $text): string
    {
        return trim((string) preg_replace('/[\s\x{00A0}\x{200B}-\x{200F}\x{202F}\x{2060}]+/u', ' ', $text));
    }

    public static function hasArabic(string $text): bool
    {
        return preg_match('/[\x{0600}-\x{06FF}]/u', $text) === 1;
    }

    /**
     * The rest of a word that opens with a consonantal ו, after its one or
     * two: Hebrew doubles that ו once a prefix comes before it ("ועדה",
     * "בוועדה", "הוועדה"), and forms also print it single ("לועדה"). Null for
     * a word that does not open with one, or is nothing but ו.
     */
    public static function vavRest(string $word): ?string
    {
        return preg_match('/^וו?(?<rest>[\x{05D0}-\x{05D4}\x{05D6}-\x{05EA}].*)$/u', $word, $match) === 1 ? $match['rest'] : null;
    }

    /**
     * A regex for a term with any Hebrew prefix chain in front of it. A term
     * written with its article ("המוסד לביטוח לאומי") is matched on its head,
     * so the chain can supply the article back ("למוסד…", "מהמוסד…"). A head
     * that opens with a consonantal ו takes it single or doubled ("ועדה",
     * "בוועדה", "לועדה"); the corpus's second spellings come first.
     */
    public function termRegex(string $term): string
    {
        $term = self::canonical($term);

        if (self::hasArabic($term)) {
            $words = array_map(static fn (string $word) => preg_quote($word, '/'), explode(' ', $term));

            return '/(?<![\x{0600}-\x{06FF}])(?<prefix>(?:و|ب|ل|ف)?(?:ال)?)' . implode(self::GAP, $words) . '(?![\x{0600}-\x{06FF}])/u';
        }

        $words = explode(' ', $term);
        if (mb_strlen($words[0]) > 2 && mb_substr($words[0], 0, 1) === 'ה' && preg_match('/^[' . self::HEB . ']$/u', mb_substr($words[0], 1, 1))) {
            $words[0] = mb_substr($words[0], 1);
        }

        $parts = array_map([self::class, 'wordRegex'], $words);
        if (! isset(self::SPELLINGS[$words[0]]) && ($rest = self::vavRest($words[0])) !== null) {
            $parts[0] = 'וו?' . preg_quote($rest, '/');
        }

        return $this->wrap(implode(self::GAP, $parts));
    }

    /**
     * A regex for a literal phrase a person or a check names — never one a
     * model wrote. `morphology`:
     *  - none: the words as written (spaces may be any gap, one line break included);
     *  - he_prefixes: any Hebrew prefix chain in front (ו, ה, ב, ל, מ, כ, ש, כש, …);
     *  - he_definite_np: as {@see termRegex()}, the article dropping after ב/ל/כ;
     *  - digits_flexible: the digits in order, ignoring spaces, dashes, dots,
     *    slashes and parentheses between them.
     * Quote marks and dashes match their Hebrew forms (״ ׳ ־) too.
     */
    public function phraseRegex(string $phrase, string $morphology = 'none', bool $wholeWord = true): string
    {
        $phrase = self::canonical($phrase);

        if ($morphology === 'digits_flexible' && preg_match('/\d/u', $phrase) === 1) {
            $parts = [];
            foreach (preg_split('//u', (string) preg_replace('/[\s\-\x{2010}-\x{2015}\x{05BE}.\/()]+/u', '', $phrase), -1, PREG_SPLIT_NO_EMPTY) as $char) {
                $parts[] = preg_quote($char, '/');
            }

            return '/(?<![\d' . self::HEB . '\w])' . implode('[\s\-\x{2010}-\x{2015}\x{05BE}.\/()]*', $parts) . '(?![\d' . self::HEB . '\w])/u';
        }

        if ($morphology === 'he_definite_np') {
            return $this->termRegex($phrase);
        }

        // Words, and punctuation as tokens of its own: spacing around a comma
        // or a full stop is not significant ("בדואר ,בפקס" = "בדואר, בפקס").
        $tokens = preg_split('/\s*([,.;:!?])\s*|\s+/u', \Normalizer::normalize($phrase, \Normalizer::FORM_C) ?: $phrase, -1, PREG_SPLIT_DELIM_CAPTURE | PREG_SPLIT_NO_EMPTY) ?: [];
        $head = '';
        $previous = null;
        foreach ($tokens as $index => $token) {
            $punctuation = preg_match('/^[,.;:!?]$/u', $token) === 1;
            if ($previous !== null) {
                $head .= $punctuation || $previous ? '\s*' : self::GAP;
            }
            // Hebrew-aware matching also accepts the corpus's known second
            // spellings, and the first word's consonantal ו single or doubled.
            $head .= match (true) {
                $punctuation => preg_quote($token, '/'),
                $morphology === 'he_prefixes' && isset(self::SPELLINGS[$token]) => self::SPELLINGS[$token],
                $morphology === 'he_prefixes' && $index === 0 && ($rest = self::vavRest($token)) !== null
                    => self::literalWord('ו') . '(?:' . self::literalWord('ו') . ')?' . self::literalWord($rest),
                default => self::literalWord($token),
            };
            $previous = $punctuation;
        }

        if ($morphology === 'he_prefixes') {
            return $wholeWord ? $this->wrap($head) : '/' . self::PREFIX . '(?<head>' . $head . ')/u';
        }

        return $wholeWord
            ? '/(?<![' . self::HEB . self::MARKS . '\w])(?<head>' . $head . ')(?![' . self::HEB . self::MARKS . '\w])/u'
            : '/(?<head>' . $head . ')/u';
    }

    /** A word as written, quote marks and dashes matching their Hebrew forms. */
    private static function literalWord(string $word): string
    {
        $classes = ['"' => '["\x{05F4}\x{201C}\x{201D}]', "'" => '[\'\x{05F3}\x{2019}]', '-' => '[\-\x{05BE}\x{2010}-\x{2015}]'];
        $classes["\u{05F4}"] = $classes['"'];
        $classes["\u{05F3}"] = $classes["'"];
        $classes["\u{05BE}"] = $classes['-'];
        $regex = '';

        foreach (preg_split('//u', $word, -1, PREG_SPLIT_NO_EMPTY) as $char) {
            $regex .= $classes[$char] ?? preg_quote($char, '/');
            // Niqqud, where a form has it, does not stop a match.
            if (preg_match('/^[\x{05D0}-\x{05EA}]$/u', $char) === 1) {
                $regex .= '[\x{0591}-\x{05C7}]*';
            }
        }

        return $regex;
    }

    /**
     * One word of a term. A word the corpus spells two ways matches both, and
     * when it carries a one-letter preposition ("לביטוח") the preposition is
     * optional, so the typo "מוסד ביטוח לאומי" is counted as a variant
     * instead of being missed.
     */
    private static function wordRegex(string $word): string
    {
        if (isset(self::SPELLINGS[$word])) {
            return self::SPELLINGS[$word];
        }

        foreach (self::SPELLINGS as $spelling => $regex) {
            if (mb_strlen($word) === mb_strlen($spelling) + 1 && str_ends_with($word, $spelling)
                && in_array(mb_substr($word, 0, 1), ['ל', 'ב', 'כ', 'ה'], true)) {
                return preg_quote(mb_substr($word, 0, 1), '/') . '?' . $regex;
            }
        }

        return preg_quote($word, '/');
    }

    private function wrap(string $head): string
    {
        return '/(?<![' . self::HEB . self::MARKS . '\w])' . self::PREFIX . '(?<head>' . $head . ')(?![' . self::HEB . self::MARKS . '\w])/u';
    }

    /**
     * About forty characters either side, on one line, with the match marked
     * so a reader (or a model) sees exactly which words were found.
     */
    public function context(string $text, int $start, int $end): string
    {
        $before = substr($text, max(0, $start - 160), min(160, $start));
        $after = substr($text, $end, 160);
        $before = mb_substr(self::canonical(mb_scrub($before)), -45);
        $after = mb_substr(self::canonical(mb_scrub($after)), 0, 45);

        return trim($before . ' ⟦' . self::canonical(substr($text, $start, $end - $start)) . '⟧ ' . $after);
    }

    /**
     * @param  list<array{int, int}>  $spans
     */
    private function overlaps(array $spans, int $start, int $end): bool
    {
        foreach ($spans as [$from, $to]) {
            if ($start < $to && $end > $from) {
                return true;
            }
        }

        return false;
    }

    /** @return list<int> */
    private function years(string $text): array
    {
        $years = [];

        if (preg_match_all('/(?<!\d)(\d{1,2})[.\/](\d{4})(?!\d)/u', $text, $matches)) {
            foreach ($matches[2] as $year) {
                $year = (int) $year;
                if ($year >= 1990 && $year <= (int) now()->year + 1) {
                    $years[] = $year;
                }
            }
        }

        return $years;
    }
}
