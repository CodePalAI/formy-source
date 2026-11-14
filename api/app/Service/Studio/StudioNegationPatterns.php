<?php

namespace App\Service\Studio;

/**
 * The exact sentence shapes in which the "not" rules read a request other
 * than OFF does (4(b) design v10, approved October 23; switched by
 * `studio:negation-rules`, {@see StudioNegationRules}). Each reads the
 * request as {@see StudioRequestText::normalize()} makes it, and looks for a
 * term T where its shape puts it: T as written, its equivalents and its
 * field's other wordings, with the letters a word carries in front. A quoted
 * wording only locates T: no word inside quotes is ever a shape's own.
 *
 *  - Keeps (A1-A4): a "does not mention T" the current message proves, which
 *    R4 would otherwise take back. Read in the current message only.
 *  - P1: the one shape where a "not" carried from an earlier message sits
 *    over a term the current message asks for.
 *  - C1: the shapes a kept reading's every "not T" must have, in the current
 *    message.
 *
 * Nothing here decides alone: StudioChat asks only where its own reading of
 * "not" (R4) would act, and only while the switch is on.
 */
final class StudioNegationPatterns
{
    /** Words of presence, any number and gender: what a form says. */
    private const PRESENT = 'מזכירות|מזכירים|מזכירה|מזכיר|מוזכרות|מוזכרים|מוזכרת|מוזכר|מופיעות|מופיעים|מופיעה|מופיע'
        . '|כתובות|כתובים|כתובה|כתוב|רשומות|רשומים|רשומה|רשום|מודפסות|מודפסים|מודפסת|מודפס'
        . '|מצוינות|מצוינים|מצוינת|מצויין|מצוין|יש';

    /** A word of presence as a word of its own, with ש/ו in front. */
    private const PRESENCE = '(?<![\p{L}\p{N}])[שו]{0,2}(?:' . self::PRESENT . ')(?![\p{L}\p{N}])';

    /** The same in Arabic, as {@see StudioArabic::fold()} writes it. */
    private const PRESENCE_AR = '(?<!\p{Arabic})[وف]?(?:تذكر|يذكر|ذكرت|ذكر|يرد|ترد|يظهر|تظهر|مكتوبة|مكتوب)(?!\p{Arabic})';

    /** Verbs of change, any person and number. */
    private const CHANGED = 'הוחלפו|הוחלפה|הוחלף|הוסרו|הוסרה|הוסר|בוטלו|בוטלה|בוטל|שונתה|שונו|שונה|עודכנו|עודכנה|עודכן'
        . '|נמחקו|נמחקה|נמחק|תוקנו|תוקנה|תוקן|הושמטו|הושמטה|הושמט|הוצאו|הוצאה|הוצא';

    /** A pronoun that stands for the forms: «בהם», «בו». */
    private const PRONOUN = '(?:בהם|בהן|בו|בה)(?![\p{L}\p{N}])';

    private const PRONOUN_AR = '(?:فيها|فيه|بها|به)(?!\p{Arabic})';

    /** A1: «טרם» with a verb of change, a pronoun after it allowed («טרם עודכנו (בהם)»). */
    private const A1 = '/(?<![\p{L}\p{N}])[שו]{0,2}טרם\s+(?:' . self::CHANGED . ')(?![\p{L}\p{N}])(?:\s+' . self::PRONOUN . ')?\s+/u';

    /**
     * A2(a): a set, «להוציא», and the forms it takes out: «(כל) (ה)טפסים(,)
     * להוציא (את) אלה/אלו/(ה)טפסים ש־ + presence (+ בהם/בו)». A set inside a
     * question frame («(מ/ב)אילו טפסים», «כמה טפסים») is none.
     */
    private const A2_SET = '/(?<![\p{L}\p{N}])(?<!אילו )(?<!כמה )(?:כל\s+)?ה?טפסים\s*,?\s+להוציא\s+(?:את\s+)?(?:אלה|אלו|ה?טפסים)\s+ש(?:'
        . self::PRESENT . ')(?![\p{L}\p{N}])(?:\s+' . self::PRONOUN . ')?\s+/u';

    /** A2(b): «אלא אם כן» as one negator, + presence (+ בהם/בו). */
    private const A2_UNLESS = '/(?<![\p{L}\p{N}])אלא\s+אם\s+כן\s+' . self::PRESENCE . '(?:\s+' . self::PRONOUN . ')?\s+/u';

    /** A3: «لم/لن» (with «يعد/تعد» read as one negator) + presence (+ فيها/فيه/بها/به). */
    private const A3 = '/(?<!\p{Arabic})[وف]?(?:لم|لن)\s+(?:(?:يعد|تعد|يعودوا)\s+)?' . self::PRESENCE_AR . '(?:\s+' . self::PRONOUN_AR . ')?\s+/u';

    /** What A3 never reads past in its clause: "only" and "not only" («إلا», «سوى», «فقط», «فحسب»), folded. */
    private const A3_ONLY = '/(?<!\p{Arabic})(?:الا|سوي|فقط|فحسب)(?!\p{Arabic})/u';

    /** A4: «(جميع|كل) النماذج سوى/إلا التي/الذي» + presence, folded. */
    private const A4 = '/(?<!\p{Arabic})(?:جميع|كل)\s+النماذج\s+(?:سوي|الا)\s+(?:التي|الذي)\s+' . self::PRESENCE_AR . '(?:\s+' . self::PRONOUN_AR . ')?\s+/u';

    /** P1: the whole message up to T, «(ו)(ב)אילו טפסים (עדיין) + presence + (בהם/בו/את)». */
    private const P1 = '/^ו?ב?אילו\s+טפסים(?:\s+עדיין)?\s+' . self::PRESENCE . '(?:\s+(?:בהם|בו|את)(?![\p{L}\p{N}]))?\s+/u';

    /** C1: a negator, presence (+ בהם/בו/את): «לא מזכירים», «שלא מופיע בהם». */
    private const C1_NEGATED = '/(?<![\p{L}\p{N}])[ושכ]{0,2}(?:לא|אין|אינו|אינה|אינם|אינן)\s+' . self::PRESENCE . '(?:\s+(?:' . self::PRONOUN . '|את(?![\p{L}\p{N}])))?\s+/u';

    private const C1_NEGATED_AR = '/(?<!\p{Arabic})[وف]?(?:لا|ليس|ليست)\s+' . self::PRESENCE_AR . '(?:\s+' . self::PRONOUN_AR . ')?\s+/u';

    /** C1: «שאין בהם/בו» hanging on the forms themselves. */
    private const C1_FORMS_WITHOUT = '/(?<![\p{L}\p{N}])(?:טפסים|הטפסים|אלה|אלו|אילו|טופס|הטופס)\s+שאין\s+' . self::PRONOUN . '\s+/u';

    /** C1: presence (+ בהם/בו/את) + X + «ולא», the "not" its next word. */
    private const C1_BUT_NOT = '/' . self::PRESENCE . '(?:\s+(?:' . self::PRONOUN . '|את(?![\p{L}\p{N}])))?\s+(?<x>(?:[^\s,.;:!?]+\s+){1,4}?)ולא\s+/u';

    /** A negator inside C1's X: «X ולא Y» then is no such sentence. */
    private const NEGATOR = '/(?<![\p{L}\p{N}])[ושכה]{0,2}(?:לא|אין|אינו|אינה|אינם|אינן|בלי|ללא|מבלי)(?![\p{L}\p{N}])/u';

    /** @var array<string, list<array{0: string, 1: bool}>> */
    private array $regexes = [];

    public function __construct(private StudioTextAnalyzer $analyzer)
    {
    }

    /**
     * The keep (A1-A4) the current message proves "does not mention T" by,
     * or null for none.
     */
    public function keeps(string $request, array $term): ?string
    {
        $text = self::text($request);
        $blank = self::blank($text);

        foreach (self::leads(self::A1, $blank) as $at) {
            // The new value's ל/ב: on a noun before T, before T's opening quote, or on T itself - never T's own first letter.
            if (preg_match('/\G[לב](?:מספר|שם|נוסח|כתובת)\s+/u', $text, $noun, 0, $at) === 1 && $this->at($text, $at + strlen($noun[0]), $term, false) !== null) {
                return 'A1';
            }
            if (preg_match('/\G[לב]"/u', $text, $quote, 0, $at) === 1 && $this->at($text, $at + strlen($quote[0]), $term, false) !== null) {
                return 'A1';
            }
            $hit = $this->at($text, $at, $term, false);
            if ($hit !== null && ! $hit['quoted'] && preg_match('/[לב]-?$/u', $hit['prefix']) === 1) {
                return 'A1';
            }
        }

        foreach ([self::A2_SET, self::A2_UNLESS] as $shape) {
            foreach (self::leads($shape, $blank) as $at) {
                if ($this->at($text, $at, $term, false) !== null) {
                    return 'A2';
                }
            }
        }

        $folded = StudioArabic::fold($text);
        $foldedBlank = self::blank($folded);
        foreach (self::leads(self::A3, $foldedBlank) as $at) {
            $hit = $this->at($folded, $at, $term, true);
            if ($hit === null) {
                continue;
            }
            preg_match('/\G[^.,;:!?؟،؛\n]*/u', $foldedBlank, $rest, 0, $hit['end']);
            if (preg_match(self::A3_ONLY, $rest[0] ?? '') !== 1) {
                return 'A3';
            }
        }
        foreach (self::leads(self::A4, $foldedBlank) as $at) {
            if ($this->at($folded, $at, $term, true) !== null) {
                return 'A4';
            }
        }

        return null;
    }

    /**
     * P1: whether the current message is exactly «(ו)(ב)אילו טפסים (עדיין) +
     * presence + (בהם/בו/את) + T», T all its words after the presence word.
     */
    public function flips(string $request, array $term): bool
    {
        $text = self::text($request);
        if (preg_match(self::P1, self::blank($text), $lead) !== 1) {
            return false;
        }
        $hit = $this->at($text, strlen($lead[0]), $term, false);

        return $hit !== null && preg_match('/\G"?\s*$/u', $text, $rest, 0, $hit['end']) === 1;
    }

    /**
     * C1: whether the current message says "not T" in a shape a kept
     * reading's "not" must have: a negator and presence before T; «שאין
     * בהם/בו» on the forms before T; or «X ולא T», presence over X.
     */
    public function patterned(string $request, array $term): bool
    {
        $text = self::text($request);
        $blank = self::blank($text);

        foreach ([self::C1_NEGATED, self::C1_FORMS_WITHOUT] as $shape) {
            foreach (self::leads($shape, $blank) as $at) {
                if ($this->at($text, $at, $term, false) !== null) {
                    return true;
                }
            }
        }
        if (preg_match_all(self::C1_BUT_NOT, $blank, $leads, PREG_OFFSET_CAPTURE) > 0) {
            foreach ($leads[0] as $index => [$lead, $position]) {
                if (preg_match(self::NEGATOR, (string) $leads['x'][$index][0]) !== 1 && $this->at($text, $position + strlen($lead), $term, false) !== null) {
                    return true;
                }
            }
        }

        $folded = StudioArabic::fold($text);
        foreach (self::leads(self::C1_NEGATED_AR, self::blank($folded)) as $at) {
            if ($this->at($folded, $at, $term, true) !== null) {
                return true;
            }
        }

        return false;
    }

    /** The request as the shapes read it: its punctuation made one, on one line. */
    private static function text(string $request): string
    {
        return StudioRequestText::normalize(str_replace("\n", ' ', $request));
    }

    /** The text with every quoted wording's letters made spaces, byte for byte: a shape's words are never quoted. */
    private static function blank(string $text): string
    {
        return (string) preg_replace_callback('/"([^"]{1,200})"/u', static fn (array $quoted) => '"' . str_repeat(' ', strlen($quoted[1])) . '"', $text);
    }

    /**
     * Where T would start after each of a shape's leads.
     *
     * @return list<int>  byte offsets
     */
    private static function leads(string $shape, string $text): array
    {
        if (preg_match_all($shape, $text, $leads, PREG_OFFSET_CAPTURE) < 1) {
            return [];
        }

        return array_map(static fn (array $lead) => $lead[1] + strlen($lead[0]), $leads[0]);
    }

    /**
     * A spelling of T that starts exactly at an offset (or right after a
     * quote mark there), with the letters it carries in front.
     *
     * @return array{end: int, prefix: string, quoted: bool}|null
     */
    private function at(string $subject, int $offset, array $term, bool $arabic): ?array
    {
        $starts = ($subject[$offset] ?? '') === '"' ? [$offset, $offset + 1] : [$offset];
        foreach ($this->spellings($term) as [$regex, $isArabic]) {
            if ($isArabic !== $arabic) {
                continue;
            }
            foreach ($starts as $start) {
                if (preg_match($regex, $subject, $match, 0, $start) === 1) {
                    return ['end' => $start + strlen($match[0]), 'prefix' => (string) ($match['prefix'] ?? ''), 'quoted' => $start !== $offset];
                }
            }
        }

        return null;
    }

    /**
     * T's spellings as anchored regexes (\G): the term with its morphology,
     * its equivalents and its field's family; a Hebrew one with the letters
     * a word carries in front (the `prefix` group), a number however it is
     * punctuated, an Arabic one over folded text, with or without its article.
     *
     * @return list<array{0: string, 1: bool}>  regex, and whether it reads folded Arabic
     */
    private function spellings(array $term): array
    {
        $key = (string) json_encode([$term['phrase'] ?? '', $term['morphology'] ?? null, $term['digits_flexible'] ?? null, $term['equivalents'] ?? []], JSON_UNESCAPED_UNICODE);
        if (isset($this->regexes[$key])) {
            return $this->regexes[$key];
        }

        $phrase = StudioTextAnalyzer::canonical((string) ($term['phrase'] ?? ''));
        $words = $phrase === '' ? [] : [
            $phrase,
            ...array_map(static fn ($equivalent) => is_array($equivalent) ? StudioTextAnalyzer::canonical((string) ($equivalent['phrase'] ?? '')) : '', (array) ($term['equivalents'] ?? [])),
            ...(StudioWordings::family([$phrase]) ?? []),
        ];
        $definite = ($term['morphology'] ?? null) === 'he_definite_np';
        $number = (bool) ($term['digits_flexible'] ?? false) || StudioPlan::looksLikeNumber($phrase);

        $regexes = [];
        foreach (array_values(array_unique(array_filter($words, static fn (string $word) => $word !== ''))) as $word) {
            if (StudioArabic::isArabic($word)) {
                $bare = str_starts_with($word, 'ال') ? mb_substr($word, 2) : $word;
                foreach (array_unique([$word, $bare, 'ال' . $bare]) as $variant) {
                    $regexes[] = [self::anchored(StudioArabic::phraseRegex($variant)), true];
                }
            } elseif ($number && preg_match('/\d/u', $word) === 1) {
                $digits = str_split((string) preg_replace('/\D+/u', '', $word));
                $regexes[] = ['/\G(?<![\p{L}\p{N}])(?<prefix>(?:[ובלמ]-?)?)' . implode('[\s\-\x{2010}-\x{2015}\x{05BE}.\/()]*', $digits) . '(?!\d)/u', false];
            } else {
                $regexes[] = [self::anchored($this->analyzer->phraseRegex($word, $definite ? 'he_definite_np' : 'he_prefixes')), false];
            }
        }

        return $this->regexes[$key] = $regexes;
    }

    /** A regex that matches only where it is tried. */
    private static function anchored(string $regex): string
    {
        return '/\G' . substr($regex, 1);
    }
}
