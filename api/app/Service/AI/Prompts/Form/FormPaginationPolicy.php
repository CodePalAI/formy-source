<?php

namespace App\Service\AI\Prompts\Form;

use Illuminate\Support\Str;

/**
 * Whether a generated classic form is one page or several.
 *
 * A single scrolling page is the default. Page breaks used to be left to the
 * model, and the prompt invited them ("if the form is too long, you can
 * paginate it", "split longer forms by meaningful sections"), so a twelve
 * question registration form routinely came back as a three-step wizard the
 * author never asked for. The decision is now made here, from things that can
 * be checked:
 *
 * - The author asked for steps or pages in so many words: the form is split,
 *   at the generator's section boundaries or, failing that, at its headings.
 * - The author asked for one page, or the form is in focused mode (which is
 *   already one question per step): no page breaks at all.
 * - Otherwise the generator's breaks survive only on a long form
 *   ({@see LONG_FORM_MIN_QUESTIONS} questions or more), and only where each
 *   page they make holds a real share of it.
 *
 * The same answer is told to the model before it writes the form, so the rule
 * shapes the draft rather than only correcting it afterwards.
 */
final class FormPaginationPolicy
{
    public const INTENT_MULTI = 'multi';

    public const INTENT_SINGLE = 'single';

    /**
     * Questions a form needs before the generator may split it unasked.
     */
    public const LONG_FORM_MIN_QUESTIONS = 20;

    /**
     * Questions each page of an unrequested split must hold. A page of one or
     * two questions is a click spent for nothing.
     */
    public const MIN_QUESTIONS_PER_PAGE = 4;

    private const PAGE_BREAK = 'nf-page-break';

    /**
     * Phrases that ask for a single page. Checked before the multi-step ones:
     * "בלי שלבים" contains a step word, and so does "not multi-step".
     */
    private const SINGLE_PATTERNS = [
        '/\b(?:single|one)[\s-]+(?:page|step|screen)\b(?!\s+(?:per|for\s+each|for\s+every|at\s+a\s+time))/iu',
        '/\ball\s+(?:the\s+)?(?:questions|fields)\s+(?:on|in)\s+(?:one|a\s+single)\s+(?:page|screen)\b/iu',
        '/\b(?:no|without)\s+(?:any\s+)?(?:steps|pages|page\s+breaks|pagination|wizard)\b/iu',
        '/(?<!\p{L})חד[\s\-־]?(?:שלבי|עמודי)(?:ת)?(?!\p{L})/u',
        '/(?<!\p{L})(?:ב|ב-)?(?:עמוד|דף|מסך)\s+(?:אחד|יחיד)(?!\p{L})(?!\s+(?:לכל|בכל|עבור\s+כל))/u',
        '/(?<!\p{L})(?:בלי|ללא)\s+(?:אשף|חלוקה|שלבים|עמודים|דפים|מעברי\s+עמוד|מעבר\s+עמוד|פיצול)(?!\p{L})/u',
    ];

    /**
     * Phrases that ask for a form split into steps or pages.
     *
     * Deliberately narrow. "Number of pages" is a question a form asks, and
     * "up to 10 pages" describes an upload, so a bare count of pages is not a
     * request for pagination; neither is a project that runs "in stages".
     */
    private const MULTI_PATTERNS = [
        '/\bmulti[\s-]*(?:step|page|stage)s?\b/iu',
        '/\bstep[\s-]+by[\s-]+step\b/iu',
        '/\bone\s+step\s+at\s+a\s+time\b/iu',
        '/\bwizard\b/iu',
        '/\bpaginat(?:e|ed|ion)\b/iu',
        '/\bpage[\s-]*breaks?\b/iu',
        '/\b(?:split|divide|break|separate|organi[sz]e)\b[^.!?\n]{0,30}\binto\b[^.!?\n]{0,20}\b(?:steps|pages|screens)\b/iu',
        '/\b(?:two|three|four|five|six|several|multiple|separate|\d+)\s+(?:steps|screens)\b/iu',
        '/\b(?:in|into|across|over)\s+(?:two|three|four|five|six|several|multiple|separate|\d+)\s+pages\b/iu',
        '/\b(?:one|a)\s+(?:section|question|topic)\s+per\s+(?:page|step|screen)\b/iu',
        '/\b(?:each|every)\s+section\s+(?:on|in)\s+(?:its\s+own|a\s+separate)\s+(?:page|step|screen)\b/iu',
        '/(?<!\p{L})רב[\s\-־]?(?:שלבי|עמודי)(?:ת)?(?!\p{L})/u',
        '/(?<!\p{L})שלב[\s\-־]+(?:אחר|אחרי)[\s\-־]+שלב(?!\p{L})/u',
        '/(?<!\p{L})(?:כ|בתור\s+|בסגנון\s+|טופס\s+)אשף(?!\p{L})/u',
        '/(?<!\p{L})אשף\s+(?:הרשמה|מילוי|שלבים)(?!\p{L})/u',
        '/(?<!\p{L})(?:מחולק|מחולקת|לחלק|חלק|מחלקים|תחלק|לפצל|פצל|מפוצל|מפוצלת|מפצלים)\s+(?:\S+\s+){0,3}?ל[\-־]?(?:שלבים|עמודים|דפים|מסכים)(?!\p{L})/u',
        '/(?<!\p{L})(?:ב)?(?:שני|שתי|שלושה|שלוש|ארבעה|ארבע|חמישה|חמש|כמה|\d+)\s+(?:שלבים|מסכים)(?!\p{L})/u',
        '/(?<!\p{L})ב[\-־]?(?:שני|שתי|שלושה|שלוש|ארבעה|ארבע|חמישה|חמש|כמה|\d+)\s+עמודים(?!\p{L})/u',
        '/(?<!\p{L})(?:טופס|שאלון|הרשמה|מילוי)\s+(?:\S+\s+){0,2}?(?:ב|ל)(?:שלבים|עמודים)(?!\p{L})/u',
        '/(?<!\p{L})(?:מעבר|מעברי)\s+עמוד(?!\p{L})/u',
        '/(?<!\p{L})(?:כל\s+)?(?:חלק|נושא|שאלה|קטגוריה)\s+(?:ב|על\s+)?(?:עמוד|מסך|שלב)\s+(?:נפרד|משלו|משלה|נפרדת)(?!\p{L})/u',
        '/(?<!\p{L})(?:חלק|נושא|שאלה)\s+(?:אחד|אחת)\s+(?:בכל|לכל)\s+(?:עמוד|מסך|שלב)(?!\p{L})/u',
    ];

    /**
     * Words that turn a multi-step phrase into a refusal of one when they
     * come just before it: "לא רב-שלבי", "I don't want a wizard".
     */
    private const NEGATION = '/(?:(?<!\p{L})(?:לא|בלי|ללא|אין|במקום)(?!\p{L})|\b(?:no|not|don\'t|dont|do\s+not|without|never|avoid|instead\s+of|rather\s+than)\b)[^.!?\n,;]{0,24}$/iu';

    /**
     * What the author's own words say about pagination, or null when they say
     * nothing about it.
     */
    public static function intent(?string $prompt): ?string
    {
        $prompt = trim((string) $prompt);

        if ($prompt === '') {
            return null;
        }

        foreach (self::SINGLE_PATTERNS as $pattern) {
            if (preg_match($pattern, $prompt) === 1) {
                return self::INTENT_SINGLE;
            }
        }

        $refused = false;

        foreach (self::MULTI_PATTERNS as $pattern) {
            if (preg_match_all($pattern, $prompt, $matches, PREG_OFFSET_CAPTURE) < 1) {
                continue;
            }

            foreach ($matches[0] as [$phrase, $offset]) {
                $before = substr($prompt, 0, $offset);

                if (preg_match(self::NEGATION, $before) === 1) {
                    $refused = true;

                    continue;
                }

                return self::INTENT_MULTI;
            }
        }

        return $refused ? self::INTENT_SINGLE : null;
    }

    /**
     * The pagination rule, as the generator is told it.
     */
    public static function promptGuidance(?string $intent, string $mode): string
    {
        if ($mode === PresentationRules::MODE_FOCUSED) {
            return 'Pagination: focused mode already shows one question per step. Never add page breaks (nf-page-break).';
        }

        if ($intent === self::INTENT_MULTI) {
            return implode("\n", [
                'Pagination: the author explicitly asked for a form in steps/pages.',
                '- Split it into 2 or more pages with nf-page-break, at meaningful section boundaries.',
                '- Every page must hold at least one question. Never start or end the form with a page break,',
                '  and never place two page breaks next to each other.',
                '- Give each page break short Hebrew next_btn_text / previous_btn_text (e.g. "המשך", "חזרה").',
            ]);
        }

        if ($intent === self::INTENT_SINGLE) {
            return 'Pagination: the author asked for a single page. Never add page breaks (nf-page-break); separate sections with nf-text headings instead.';
        }

        return implode("\n", [
            'Pagination: a single scrolling page is the default. Do NOT add page breaks (nf-page-break).',
            '- Separate sections with nf-text headings (<h2>) instead of page breaks.',
            '- The only exception: a long form of ' . self::LONG_FORM_MIN_QUESTIONS . ' or more questions that falls into clearly',
            '  separate sections may be split at those sections, each page holding at least '
                . self::MIN_QUESTIONS_PER_PAGE . ' questions.',
            '- Page breaks in shorter forms are removed automatically, so never use them to shorten a form.',
        ]);
    }

    /**
     * Apply the rule to a sanitized blueprint's blocks.
     *
     * @param  list<array<string, mixed>>  $properties
     * @return list<array<string, mixed>>
     */
    public static function apply(array $properties, ?string $authorPrompt, string $mode = PresentationRules::MODE_CLASSIC): array
    {
        $properties = array_values(array_filter($properties, 'is_array'));

        if ($mode === PresentationRules::MODE_FOCUSED) {
            return self::withoutPageBreaks($properties);
        }

        $intent = self::intent($authorPrompt);

        if ($intent === self::INTENT_SINGLE) {
            return self::withoutPageBreaks($properties);
        }

        if ($intent === self::INTENT_MULTI) {
            $paged = self::normalize($properties, 1);

            if (! self::hasPageBreak($paged)) {
                $paged = self::normalize(self::splitAtHeadings($paged), 1);
            }

            return $paged;
        }

        if (self::questionCount($properties) < self::LONG_FORM_MIN_QUESTIONS) {
            return self::withoutPageBreaks($properties);
        }

        return self::normalize($properties, self::MIN_QUESTIONS_PER_PAGE);
    }

    /**
     * Whether a block is something the respondent answers.
     */
    public static function isQuestion(array $block): bool
    {
        $type = is_string($block['type'] ?? null) ? $block['type'] : '';

        return $type !== ''
            && ! str_starts_with($type, 'nf-')
            && ($block['hidden'] ?? false) !== true;
    }

    /**
     * @param  list<array<string, mixed>>  $properties
     */
    public static function questionCount(array $properties): int
    {
        return count(array_filter($properties, static fn ($block) => is_array($block) && self::isQuestion($block)));
    }

    /**
     * @param  list<array<string, mixed>>  $properties
     */
    public static function hasPageBreak(array $properties): bool
    {
        foreach ($properties as $block) {
            if (self::isPageBreak($block)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  list<array<string, mixed>>  $properties
     * @return list<array<string, mixed>>
     */
    private static function withoutPageBreaks(array $properties): array
    {
        return array_values(array_filter($properties, static fn ($block) => ! self::isPageBreak($block)));
    }

    /**
     * Drop the breaks that would make a page with too little on it, and the
     * ones that open or close the form.
     *
     * A page short of `$minQuestions` is merged into the page after it, or
     * into the one before when it is the last. Repeated until every page is
     * big enough or there is only one page left.
     *
     * @param  list<array<string, mixed>>  $properties
     * @return list<array<string, mixed>>
     */
    private static function normalize(array $properties, int $minQuestions): array
    {
        // A hidden page break splits nothing until logic reveals it, and the
        // logic pass runs after this one. Generated hidden breaks are noise.
        $properties = array_values(array_filter(
            $properties,
            static fn ($block) => ! self::isPageBreak($block) || ($block['hidden'] ?? false) !== true,
        ));

        while (true) {
            $pages = self::pages($properties);

            if (count($pages) < 2) {
                return self::withoutPageBreaks($properties);
            }

            $drop = null;

            foreach ($pages as $index => $page) {
                if ($page['questions'] >= $minQuestions) {
                    continue;
                }

                // The break closing this page, or for the last page the break
                // that opened it.
                $drop = $page['closedBy'] ?? $page['openedBy'];
                break;
            }

            if ($drop === null) {
                return $properties;
            }

            array_splice($properties, $drop, 1);
        }
    }

    /**
     * The pages a block list makes, with the index of the break on each side.
     *
     * @param  list<array<string, mixed>>  $properties
     * @return list<array{questions: int, openedBy: ?int, closedBy: ?int}>
     */
    private static function pages(array $properties): array
    {
        $pages = [];
        $current = ['questions' => 0, 'openedBy' => null, 'closedBy' => null];

        foreach ($properties as $index => $block) {
            if (self::isPageBreak($block)) {
                $current['closedBy'] = $index;
                $pages[] = $current;
                $current = ['questions' => 0, 'openedBy' => $index, 'closedBy' => null];

                continue;
            }

            if (self::isQuestion($block)) {
                $current['questions']++;
            }
        }

        $pages[] = $current;

        return $pages;
    }

    /**
     * Put a break before every section heading that follows a question, for
     * an author who asked for steps and got a generator that did not split.
     *
     * @param  list<array<string, mixed>>  $properties
     * @return list<array<string, mixed>>
     */
    private static function splitAtHeadings(array $properties): array
    {
        $split = [];
        $questionsSinceBreak = 0;

        foreach ($properties as $block) {
            if ($questionsSinceBreak > 0 && self::isSectionHeading($block)) {
                $split[] = [
                    'id' => Str::uuid()->toString(),
                    'type' => self::PAGE_BREAK,
                    'name' => 'מעבר עמוד',
                    'next_btn_text' => 'המשך',
                    'previous_btn_text' => 'חזרה',
                ];
                $questionsSinceBreak = 0;
            }

            if (self::isQuestion($block)) {
                $questionsSinceBreak++;
            }

            $split[] = $block;
        }

        return $split;
    }

    private static function isSectionHeading(array $block): bool
    {
        return ($block['type'] ?? null) === 'nf-text'
            && preg_match('/<h[1-3]\b/i', (string) ($block['content'] ?? '')) === 1;
    }

    private static function isPageBreak(mixed $block): bool
    {
        return is_array($block) && ($block['type'] ?? null) === self::PAGE_BREAK;
    }
}
