<?php

namespace App\Service\Studio;

/**
 * Where new text in a plan may come from: the person's own request. A
 * replacement or an added line is accepted only when it is part of what
 * they wrote — compared after the usual normalisation (Unicode NFC, one
 * kind of quote, maqaf as a dash, niqqud and spacing ignored) — or when it
 * is what a deterministic formatter makes of something they wrote: the
 * same phone number laid out differently, or a month and year as MM.YYYY.
 *
 * Nothing a model read in a document can become text in a form this way.
 */
class StudioProvenance
{
    /** Words that join list items, and may go with the item taken out. */
    private const JOINING = ['או', 'ו', 'וגם', 'גם', 'and', 'or'];

    private const MONTHS = [
        'ינואר' => 1, 'פברואר' => 2, 'מרץ' => 3, 'מרס' => 3, 'אפריל' => 4, 'מאי' => 5, 'יוני' => 6,
        'יולי' => 7, 'אוגוסט' => 8, 'ספטמבר' => 9, 'אוקטובר' => 10, 'נובמבר' => 11, 'דצמבר' => 12,
    ];

    /**
     * The new text as it should be written, or null when it does not come
     * from the request.
     */
    public static function fromRequest(string $text, string $request): ?string
    {
        $text = StudioTextAnalyzer::canonical($text);
        if ($text === '') {
            return null;
        }

        $needle = self::normalize($text);
        $haystack = self::normalize($request);

        if ($needle !== '' && str_contains($haystack, $needle)) {
            return $text;
        }

        // The same number however it is laid out.
        if (StudioPlan::looksLikeNumber($text)) {
            $digits = (string) preg_replace('/\D/u', '', $text);
            preg_match_all('/[\d*][\d\s\-\x{2010}-\x{2015}\x{05BE}.\/()*]*\d/u', $request, $numbers);
            foreach ($numbers[0] as $number) {
                if ((string) preg_replace('/\D/u', '', $number) === $digits) {
                    return $text;
                }
            }
        }

        // A month and year, as the version date is printed.
        if (preg_match('/^(\d{1,2})[.\/](\d{4})$/u', $text, $date) === 1) {
            foreach (self::MONTHS as $name => $month) {
                if ((int) $date[1] === $month && preg_match('/' . $name . '\s*' . $date[2] . '/u', $request) === 1) {
                    return sprintf('%02d.%s', $month, $date[2]);
                }
            }
        }

        return null;
    }

    /**
     * A replacement that only takes words out of the text it replaces, when
     * every word it takes out is one the request names: "הסירו את בפקס"
     * turns "בדואר, בפקס או" into "בדואר או". The words left are the form's
     * own, in its order; punctuation and a joining "או" may go with the
     * word. Null when the new text is anything else.
     *
     * @param  list<string>  $finds  the texts the replacement would replace
     */
    public static function trimmed(string $text, array $finds, string $request): ?string
    {
        $text = StudioTextAnalyzer::canonical($text);
        $kept = self::words($text);
        if ($kept === []) {
            return null;
        }

        $named = array_map([self::class, 'stem'], self::words($request));

        foreach ($finds as $find) {
            $words = self::words((string) $find);
            if (count($kept) >= count($words)) {
                continue;
            }

            $removed = [];
            $at = 0;
            foreach ($words as $word) {
                if ($at < count($kept) && $kept[$at] === $word) {
                    $at++;
                } else {
                    $removed[] = $word;
                }
            }

            $content = array_values(array_filter($removed, static fn (string $word) => ! in_array($word, self::JOINING, true)));
            $namedOnly = collect($content)->every(static fn (string $word) => in_array(self::stem($word), $named, true));

            if ($at === count($kept) && $content !== [] && $namedOnly && self::onlyMarksOf($text, (string) $find)) {
                return $text;
            }
        }

        return null;
    }

    /**
     * Besides its words, the new text has only spacing and marks the text it
     * replaces has: no symbol, and no invisible direction or format mark.
     */
    private static function onlyMarksOf(string $text, string $find): bool
    {
        $marks = static fn (string $value) => (string) preg_replace('/[\p{L}\p{N}\s]+/u', '', strtr(
            (string) (\Normalizer::normalize($value, \Normalizer::FORM_C) ?: $value),
            ['״' => '"', '׳' => "'", '“' => '"', '”' => '"', '’' => "'"],
        ));
        $allowed = $marks($find);

        foreach (mb_str_split($marks($text)) as $mark) {
            if (preg_match('/\p{Cf}/u', $mark) === 1 || ! str_contains($allowed, $mark)) {
                return false;
            }
        }

        return true;
    }

    /** @return list<string> the words of a text, normalised, without punctuation */
    private static function words(string $text): array
    {
        $text = (string) (\Normalizer::normalize($text, \Normalizer::FORM_C) ?: $text);
        $text = (string) preg_replace('/[\x{0591}-\x{05C7}]/u', '', strtr($text, ['״' => '"', '׳' => "'", '“' => '"', '”' => '"', '’' => "'"]));
        preg_match_all('/[\p{L}\p{N}]+(?:["\'.\/][\p{L}\p{N}]+)*/u', $text, $matches);

        return array_map('mb_strtolower', $matches[0]);
    }

    /** A Hebrew word without the prefixes ו ש ה ב ל מ כ it may carry: "בפקס" and "הפקס" are both "פקס". */
    private static function stem(string $word): string
    {
        $stem = (string) preg_replace('/^ו?(?:כש|ש)?(?:[בלכמ]ה?|ה)?/u', '', $word);

        return mb_strlen($stem) >= 2 ? $stem : $word;
    }

    public static function normalize(string $text): string
    {
        $text = \Normalizer::normalize($text, \Normalizer::FORM_C) ?: $text;
        $text = (string) preg_replace('/[\x{0591}-\x{05C7}]/u', '', $text);
        $text = strtr($text, ['״' => '"', '“' => '"', '”' => '"', '„' => '"', '׳' => "'", '’' => "'", '‘' => "'", '־' => '-', '–' => '-', '—' => '-']);
        $text = (string) preg_replace('/\s*([,.;:!?()\-"\'])\s*/u', '$1', $text);

        return mb_strtolower(StudioTextAnalyzer::canonical($text));
    }
}
