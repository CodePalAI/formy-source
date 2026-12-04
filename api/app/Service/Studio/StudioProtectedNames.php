<?php

namespace App\Service\Studio;

/**
 * Statutory phrases a change of a name keeps as they are: a law, its
 * regulations, an ordinance or an order named after the subject, and a levy
 * ("דמי …"). An organisation renamed after its statute must not rename the
 * statute, nor the contributions named after it.
 *
 * A workspace may list its own (its profile's `protected_phrases`); a change
 * keeps those whose subject it names. Otherwise they are derived from the
 * change itself - each legal word before each form of the names it changes
 * ("הביטוח הלאומי", "ביטוח לאומי", the name without its first word) - and
 * only the ones the library prints are kept.
 */
final class StudioProtectedNames
{
    /** Words that name a statute or a levy. */
    private const HEADS = ['חוק', 'תקנות', 'פקודת', 'צו', 'דמי'];

    /** The same in Arabic: a law, regulations (and a regulation), an order, fees and contributions. */
    private const ARABIC_HEADS = ['قانون', 'أنظمة', 'نظام', 'أمر', 'رسوم', 'اشتراكات'];

    /** Prefixes a Hebrew word may carry in front of the words it shares with another. */
    private const PREFIX = '/^(?:ו?(?:כש|ש)?(?:מה|לה|בה|כה|ה|מ|ב|ל|כ)?)/u';

    private const MAX_PAIRS = 6;

    /**
     * @param  list<array{find: string, replace: ?string}>  $pairs  what a rule changes, and to what
     * @param  list<string>|null  $profile  the workspace's own phrases; null derives them
     * @param  array<string, string>  $texts  the library, which a derived phrase must be printed in
     * @return list<string>
     */
    public static function for(array $pairs, ?array $profile, array $texts): array
    {
        $pairs = array_slice(array_values(array_filter($pairs, static fn ($pair) => is_array($pair) && is_string($pair['find'] ?? null))), 0, self::MAX_PAIRS);
        if ($pairs === []) {
            return [];
        }

        if ($profile !== null) {
            $words = [];
            foreach ($pairs as $pair) {
                array_push($words, ...self::words($pair['find']), ...self::words((string) ($pair['replace'] ?? '')));
            }

            return array_values(array_filter($profile, static fn (string $phrase) => self::about($phrase, $words)));
        }

        $found = [];
        foreach ($pairs as $pair) {
            $subjects = [];
            foreach ([$pair['find'], (string) ($pair['replace'] ?? '')] as $name) {
                foreach (self::subjects($name) as $subject) {
                    $subjects[$subject] = true;
                }
            }
            if ($subjects === []) {
                continue;
            }
            foreach (self::printed(array_keys($subjects), $texts) as $phrase) {
                $found[$phrase] = true;
            }
        }

        return array_keys($found);
    }

    /**
     * The statutes and levies named after an Arabic name that the library
     * prints («قانون التأمين الوطني»), matched as the engine matches Arabic:
     * a change of the name in Arabic keeps them as they are, as the Hebrew
     * change keeps its own. A name of one word names no body.
     *
     * @param  array<string, string>  $texts
     * @return list<string>
     */
    public static function arabic(string $find, array $texts): array
    {
        $find = trim((string) preg_replace('/\s+/u', ' ', $find));
        if (count(explode(' ', $find)) < 2) {
            return [];
        }

        // Each text folded once: only one that prints the name itself is looked at for the phrases.
        $named = StudioArabic::phraseRegex($find);
        $phrases = [];
        foreach (self::ARABIC_HEADS as $head) {
            $phrases[$head . ' ' . $find] = StudioArabic::phraseRegex($head . ' ' . $find);
        }
        $found = [];
        foreach ($texts as $text) {
            if ($text === '' || ! StudioArabic::has($text)) {
                continue;
            }
            $folded = StudioArabic::fold($text);
            if (preg_match($named, $folded) !== 1) {
                continue;
            }
            foreach ($phrases as $phrase => $regex) {
                if (! isset($found[$phrase]) && preg_match($regex, $folded) === 1) {
                    $found[$phrase] = true;
                }
            }
            if (count($found) === count($phrases)) {
                break;
            }
        }

        return array_values(array_filter(array_keys($phrases), static fn (string $phrase) => isset($found[$phrase])));
    }

    /**
     * The forms of a name a statute may be named after: as written, without
     * its articles, with them, and without its first word ("המוסד לביטוח
     * לאומי" → "ביטוח לאומי", "הביטוח הלאומי"). Only a Hebrew name of two
     * words or more is the name of a body.
     *
     * @return list<string>
     */
    private static function subjects(string $name): array
    {
        $words = array_values(array_filter(explode(' ', StudioTextAnalyzer::canonical($name)), static fn (string $word) => $word !== ''));
        if (count($words) < 2 || preg_match('/^\p{Hebrew}/u', $words[0]) !== 1) {
            return [];
        }

        $tail = array_slice($words, 1);
        $tail[0] = (string) preg_replace('/^[לבמכ](?=\p{Hebrew}{3})/u', '', $tail[0]);
        $forms = [];
        foreach ([$words, $tail] as $form) {
            $bare = array_map(static fn (string $word) => (string) preg_replace('/^ה(?=\p{Hebrew}{2})/u', '', $word), $form);
            $definite = array_map(static fn (string $word) => preg_match('/^\p{Hebrew}/u', $word) === 1 ? 'ה' . $word : $word, $bare);
            foreach ([$form, $bare, $definite] as $variant) {
                $forms[implode(' ', $variant)] = true;
            }
        }

        return array_keys($forms);
    }

    /**
     * The phrases a legal word before one of these subjects makes that the
     * library prints, in one pass over each text.
     *
     * @param  list<string>  $subjects
     * @param  array<string, string>  $texts
     * @return list<string>
     */
    private static function printed(array $subjects, array $texts): array
    {
        $gap = '[\s\x{00A0}]+';
        $alternatives = array_map(static fn (string $subject) => implode($gap, array_map(static fn (string $word) => preg_quote($word, '/'), explode(' ', $subject))), $subjects);
        usort($alternatives, static fn (string $a, string $b) => strlen($b) <=> strlen($a));
        $regex = '/(?<![\p{Hebrew}\w])[ובלמהכש]{0,3}(?<head>' . implode('|', self::HEADS) . ')' . $gap . '(?<subject>' . implode('|', $alternatives) . ')(?![\p{Hebrew}\w])/u';

        $found = [];
        foreach ($texts as $text) {
            if ($text === '' || ! preg_match_all($regex, $text, $matches, PREG_SET_ORDER)) {
                continue;
            }
            foreach ($matches as $match) {
                $found[$match['head'] . ' ' . StudioTextAnalyzer::canonical($match['subject'])] = true;
            }
        }

        return array_keys($found);
    }

    /**
     * Whether a change names a phrase's subject (the phrase without its
     * legal word): every word of it among the change's words, prefixes
     * aside ("לביטוח" names "הביטוח").
     *
     * @param  list<string>  $words
     */
    private static function about(string $phrase, array $words): bool
    {
        $own = self::words($phrase);
        if (count($own) > 1 && in_array($own[0], self::HEADS, true)) {
            array_shift($own);
        }
        if ($own === []) {
            return false;
        }

        foreach ($own as $word) {
            $stems = self::stems($word);
            if (! collect($words)->contains(static fn (string $other) => array_intersect($stems, self::stems($other)) !== [])) {
                return false;
            }
        }

        return true;
    }

    /** @return list<string> */
    private static function words(string $text): array
    {
        return array_values(array_filter(explode(' ', StudioTextAnalyzer::canonical($text)), static fn (string $word) => mb_strlen($word) >= 2));
    }

    /**
     * A word with each prefix chain it may carry taken off, three letters
     * at least: "הלאומי" is "הלאומי" and "לאומי".
     *
     * @return list<string>
     */
    private static function stems(string $word): array
    {
        $stems = [$word];
        for ($length = 1; $length <= 3 && $length < mb_strlen($word); $length++) {
            $prefix = mb_substr($word, 0, $length);
            $rest = mb_substr($word, $length);
            if (mb_strlen($rest) >= 3 && preg_replace(self::PREFIX, '', $prefix) === '') {
                $stems[] = $rest;
            }
        }

        return $stems;
    }
}
