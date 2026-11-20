<?php

namespace App\Service\Studio;

/**
 * The replacement a rename produces after a given Hebrew prefix chain.
 *
 * A direct port of `inflect()` in `services/docs-engine/app/morph.py`, used
 * only to show people the variant table before anything runs ("למוסד לביטוח
 * לאומי ← לביטוח הלאומי"). The engine computes the strings it writes itself;
 * nothing here, and nothing a model says, becomes replacement text.
 *
 *   במוסד לביטוח לאומי  → בביטוח הלאומי
 *   למוסד לביטוח לאומי  → לביטוח הלאומי
 *   מהמוסד לביטוח לאומי → מהביטוח הלאומי
 *   שהמוסד לביטוח לאומי → שהביטוח הלאומי
 */
class StudioMorphology
{
    public const DEFINITE = 'he_definite_np';
    public const BARE = 'he_bare_np';
    public const LITERAL = 'literal';

    public const MORPHOLOGIES = [self::DEFINITE, self::BARE, self::LITERAL];

    private const PREFIX = '/^(?<vav>ו)?(?<sh>כש|ש)?(?<prep>מה|לה|בה|כה|ה|מ|ב|ל|כ)?$/u';

    public static function inflect(string $prefix, string $replace, string $morphology = self::DEFINITE): string
    {
        $replace = StudioTextAnalyzer::canonical($replace);

        if (! preg_match(self::PREFIX, $prefix, $parts)) {
            return $prefix . $replace;
        }

        $lead = ($parts['vav'] ?? '') . ($parts['sh'] ?? '');
        $prep = $parts['prep'] ?? '';
        [$hasArticle, $bare] = self::splitArticle($replace);

        if ($morphology === self::LITERAL || ! $hasArticle) {
            return $lead . $prep . $replace;
        }

        return match ($prep) {
            'ב', 'ל', 'כ' => $lead . $prep . $bare,
            // "להמוסד" is a misspelling of "למוסד"; never write "להביטוח".
            'לה', 'בה', 'כה' => $lead . mb_substr($prep, 0, 1) . $bare,
            'ה', 'מה' => $lead . mb_substr($prep, 0, -1) . $replace,
            'מ' => $lead . 'מ' . $replace,
            default => $lead . $replace,
        };
    }

    /**
     * Whether a prefix chain makes the name after it definite, as the engine
     * reads it: an article ("המוסד", "מהמוסד") or one swallowed by ב/ל/כ
     * ("למוסד"). No prefix ("מוסד") or a bare מ ("ממוסד") is not: those are
     * the forms the engine changes only on a decision.
     */
    public static function isDefinite(string $prefix): bool
    {
        if (! preg_match(self::PREFIX, $prefix, $parts)) {
            return false;
        }

        return ! in_array($parts['prep'] ?? '', ['', 'מ'], true);
    }

    /**
     * The prefix chain in front of a matched surface form, given the head the
     * rule names: "למוסד לביטוח לאומי" with "המוסד לביטוח לאומי" → "ל".
     */
    public static function prefixOf(string $surface, string $find): string
    {
        $surface = StudioTextAnalyzer::canonical($surface);
        [, $head] = self::splitArticle(StudioTextAnalyzer::canonical($find));
        $firstWord = explode(' ', $head)[0] ?? $head;
        $firstSurface = explode(' ', $surface)[0] ?? $surface;

        // A head opening with a consonantal ו, single or doubled ("בוועדה",
        // "לועדה"): the ו belongs to the head, never to the prefix.
        if (($rest = StudioTextAnalyzer::vavRest($firstWord)) !== null) {
            $position = mb_strrpos($firstSurface, $rest);
            if ($position !== false) {
                $vavs = 0;
                while ($vavs < 2 && $position - $vavs - 1 >= 0 && mb_substr($firstSurface, $position - $vavs - 1, 1) === 'ו') {
                    $vavs++;
                }

                return $vavs === 0 ? mb_substr($firstSurface, 0, $position) : mb_substr($firstSurface, 0, $position - $vavs);
            }
        }

        // Spelling variants ("בטוח"/"ביטוח") shift letters; anchor on the
        // last occurrence of the head's first letters instead of exact text.
        $position = mb_strrpos($firstSurface, $firstWord);
        if ($position === false) {
            $position = mb_strrpos($firstSurface, mb_substr($firstWord, 0, 2));
        }

        return $position === false ? '' : mb_substr($firstSurface, 0, $position);
    }

    /**
     * A phrase whose head (after a written article, for a definite phrase)
     * opens with a consonantal ו, in its other spelling: "ועדה רפואית" ↔
     * "וועדה רפואית", "הוועדה הרפואית" ↔ "הועדה הרפואית". Null for any
     * other phrase. The engine reads each spelling as written, so a plan
     * sends both.
     */
    public static function otherVavSpelling(string $phrase, string $morphology): ?string
    {
        $doubled = self::vavDoubled($phrase, $morphology);

        return $doubled === null ? null : self::withVav($phrase, ! $doubled, $morphology);
    }

    /**
     * Whether an occurrence's head is written with the other spelling of the
     * ו that opens a phrase (single where the phrase doubles it, or the
     * reverse): what an engine that reads the phrase as written leaves.
     */
    public static function otherVav(string $surface, string $phrase, string $morphology): bool
    {
        $doubled = self::vavDoubled($phrase, $morphology);
        if ($doubled === null) {
            return false;
        }
        $first = explode(' ', StudioTextAnalyzer::canonical($surface))[0];

        return str_starts_with(mb_substr($first, mb_strlen(self::prefixOf($surface, $phrase))), 'וו') !== $doubled;
    }

    /** Whether a phrase's head opens with a doubled ו; null when it opens with no consonantal ו. */
    public static function vavDoubled(string $phrase, string $morphology): ?bool
    {
        [, $head] = self::headOf($phrase, $morphology);
        $first = explode(' ', $head)[0];
        if (in_array($first, ['וואטסאפ', 'ווטסאפ'], true) || StudioTextAnalyzer::vavRest($first) === null) {
            return null;
        }

        return str_starts_with($first, 'וו');
    }

    /**
     * The phrase with its head's consonantal ו single or doubled, as the
     * occurrence it replaces spells it; any other phrase as it is.
     */
    public static function withVav(string $phrase, bool $doubled, string $morphology): string
    {
        [$article, $head] = self::headOf($phrase, $morphology);
        $words = explode(' ', $head);
        $rest = in_array($words[0], ['וואטסאפ', 'ווטסאפ'], true) ? null : StudioTextAnalyzer::vavRest($words[0]);
        if ($rest === null) {
            return StudioTextAnalyzer::canonical($phrase);
        }
        $words[0] = ($doubled ? 'וו' : 'ו') . $rest;

        return $article . implode(' ', $words);
    }

    /**
     * A phrase's written article (for a definite phrase) and the head after it.
     *
     * @return array{0: string, 1: string}
     */
    private static function headOf(string $phrase, string $morphology): array
    {
        $phrase = StudioTextAnalyzer::canonical($phrase);
        if ($morphology === self::DEFINITE) {
            [$hasArticle, $head] = self::splitArticle($phrase);

            return [$hasArticle ? 'ה' : '', $head];
        }

        return ['', $phrase];
    }

    /**
     * @return array{0: bool, 1: string}  [has the article, the phrase without it]
     */
    public static function splitArticle(string $phrase): array
    {
        $phrase = StudioTextAnalyzer::canonical($phrase);

        if (mb_strlen($phrase) > 2 && mb_substr($phrase, 0, 1) === 'ה'
            && preg_match('/^[\x{05D0}-\x{05EA}]$/u', mb_substr($phrase, 1, 1))) {
            return [true, mb_substr($phrase, 1)];
        }

        return [false, $phrase];
    }
}
