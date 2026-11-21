<?php

namespace App\Service\AI\Prompts\Form;

/**
 * Whether a form description asks, in so many words, for one question at a time.
 *
 * The composer reads the same phrases as the author types and flips its
 * רציף / שלב-אחר-שלב control where they can see it, so this is the safety net
 * behind it: a request that arrives without the author's own choice (an older
 * tab, an API caller) and says "שאלה אחת בכל פעם" or "Typeform-style" is built
 * focused from the start. Decided before the model is asked, so the field
 * types and constraints of `PresentationRules` match the form that comes back
 * rather than a classic form being pruned into a focused one afterwards.
 *
 * An explicit choice is never overridden: `presentation_style_source` is
 * `author` when someone picked the experience on the control.
 *
 * Mirrors `client/lib/forms/presentation-intent.js`. Change both together; each
 * has a test with the same phrases.
 */
final class PresentationIntent
{
    public const PARAM_SOURCE = 'presentation_style_source';

    /** Someone chose the experience on a control. Never overridden. */
    public const SOURCE_AUTHOR = 'author';

    /** The client read the description and chose for it. */
    public const SOURCE_DETECTED = 'detected';

    /** Nobody chose; the product default applied. */
    public const SOURCE_DEFAULT = 'default';

    /** Set here, when the server read the description itself. */
    public const SOURCE_PROMPT = 'prompt';

    public const CLIENT_SOURCES = [self::SOURCE_AUTHOR, self::SOURCE_DETECTED, self::SOURCE_DEFAULT];

    private const TYPEFORM_HE = '(?:טייפ ?פורם|טייפ ?פורמס|טיפ ?פורם|typeform)';

    private const TYPEFORM_AR = '(?:تايب ?فورم|تيب ?فورم|typeform)';

    private const NEGATIONS = [
        'לא', 'בלי', 'ללא', 'אל', 'אין', 'במקום',
        'not', 'no', 'without', 'dont', 'never', 'instead', 'avoid',
        'لا', 'بدون', 'ليس', 'غير', 'دون', 'بلا',
    ];

    private const NEGATION_WINDOW = 3;

    /**
     * The generation params with the presentation the description asks for,
     * when nobody chose one on a control.
     *
     * @param  array<string, mixed>  $params
     * @return array<string, mixed>
     */
    public static function apply(array $params, string $prompt): array
    {
        $style = $params['presentation_style'] ?? null;
        $source = $params[self::PARAM_SOURCE] ?? null;

        if ($style === PresentationRules::MODE_FOCUSED || $source === self::SOURCE_AUTHOR) {
            return $params;
        }

        if (!self::asksForOneQuestionAtATime($prompt)) {
            return $params;
        }

        $params['presentation_style'] = PresentationRules::MODE_FOCUSED;
        $params[self::PARAM_SOURCE] = self::SOURCE_PROMPT;

        return $params;
    }

    public static function asksForOneQuestionAtATime(string $text): bool
    {
        $normalized = self::normalize($text);
        if (mb_strlen($normalized) < 6) {
            return false;
        }

        foreach (self::patterns() as $pattern) {
            if (!preg_match_all($pattern, $normalized, $matches, PREG_OFFSET_CAPTURE)) {
                continue;
            }
            foreach ($matches[0] as [, $byteOffset]) {
                if (!self::isNegated(substr($normalized, 0, $byteOffset))) {
                    return true;
                }
            }
        }

        return false;
    }

    public static function normalize(string $text): string
    {
        $text = class_exists(\Normalizer::class) ? (\Normalizer::normalize($text, \Normalizer::FORM_KC) ?: $text) : $text;
        $text = mb_strtolower($text, 'UTF-8');
        // Hebrew points and cantillation (not the maqaf, which joins words),
        // Arabic harakat and the superscript alef.
        $text = preg_replace('/[\x{0591}-\x{05BD}\x{05BF}-\x{05C7}\x{064B}-\x{065F}\x{0670}]/u', '', $text);
        // A line break ends a clause as surely as a full stop does.
        $text = preg_replace('/\s*\n\s*/u', ' . ', $text);
        $text = preg_replace('/[\x{0022}\x{0027}\x{05F3}\x{05F4}\x{2018}\x{2019}\x{201C}\x{201D}`]/u', '', $text);
        $text = preg_replace('/[\x{002D}\x{05BE}\x{2010}-\x{2015}\x{0640}_\/]+/u', ' ', $text);
        $text = preg_replace('/[أإآ]/u', 'ا', $text);
        $text = str_replace(['ة', 'ى'], ['ه', 'ي'], $text);
        $text = preg_replace('/\s+/u', ' ', $text);

        return trim($text);
    }

    /** @return list<string> */
    private static function patterns(): array
    {
        $he = self::TYPEFORM_HE;
        $ar = self::TYPEFORM_AR;

        return [
            // Hebrew
            '/שאלה (?:אחת |בודדת )?(?:ב|ל)?כל (?:פעם|מסך|עמוד|דף|שלב|שקופית)/u',
            '/שאלה אחת (?:ל|על ה|על)(?:מסך|עמוד|דף)/u',
            '/שאלה אחרי שאלה/u',
            '/שלב (?:אחר|אחרי) שלב/u',
            '/(?:מסך|עמוד|דף|שקופית)(?: נפרד| משלה| אחד)? (?:ל|עבור )כל שאלה/u',
            '/כל שאלה (?:ב|על )(?:ה)?(?:מסך|עמוד|דף|שקופית) (?:נפרד|משלה|משלו|חדש)/u',
            "/(?:כמו|בסגנון|בדומה ל|סטייל|דמוי|נוסח)\\s?(?:ב|ל|ה)?\\s?{$he}/u",

            // English
            '/\bone question (?:at a time|per (?:screen|page|step|slide|view)|(?:on|in) (?:each|every) (?:screen|page|step|slide))\b/u',
            '/\b(?:each|every) question (?:on|in|gets) (?:its own|a separate|a new|a single|one) (?:screen|page|step|slide)\b/u',
            '/\b(?:a |one )?(?:screen|page|slide) (?:per|for each|for every) question\b/u',
            '/\bquestion by question\b/u',
            '/\bstep by step\b/u',
            '/\btypeform (?:style|like|esque)\b/u',
            '/\b(?:like|similar to|style of|in the style of|a la) (?:a )?typeform\b/u',

            // Arabic
            '/سؤال(?:ا)? واحد(?:ا)? (?:في كل|بكل|لكل|كل) ?(?:مره|شاشه|صفحه|خطوه)/u',
            '/سؤال(?:ا)? (?:في كل|بكل) ?مره/u',
            '/سؤال(?:ا)? (?:تلو|بعد) (?:الاخر|سؤال)/u',
            '/خطوه بخطوه/u',
            '/(?:شاشه|صفحه)(?: منفصله| مستقله| خاصه)? لكل سؤال/u',
            '/كل سؤال (?:في|على) (?:شاشه|صفحه) (?:منفصله|مستقله|خاصه|جديده)/u',
            "/(?:مثل|على طريقه|باسلوب|بنمط|بشكل)\\s?{$ar}/u",
        ];
    }

    /**
     * A negation a few words before the phrase, within its own clause: in "no
     * page breaks, one question at a time" the "no" belongs to the page breaks.
     */
    private static function isNegated(string $before): bool
    {
        $clauses = preg_split('/[.,;:!?\x{060C}\x{061B}\x{061F}]/u', $before);
        $clause = trim((string) end($clauses));
        if ($clause === '') {
            return false;
        }

        $words = array_slice(explode(' ', $clause), -self::NEGATION_WINDOW);
        foreach ($words as $word) {
            $bare = preg_replace('/[^\p{L}]/u', '', $word);
            if (in_array($bare, self::NEGATIONS, true) || preg_match('/^[ושכה](?:לא|בלי|ללא)$/u', $bare)) {
                return true;
            }
        }

        return false;
    }
}
