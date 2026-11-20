<?php

namespace App\Service\AI\FormChat;

use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;

/**
 * What the form assistant knows about the rest of the product, chosen for the
 * message in front of it.
 *
 * The assistant answers questions about Formy from a short list, and the rule
 * that keeps it honest is that it answers from that list *only* — anything
 * else is "I don't know, write to support". That rule is right, and it made
 * every capability nobody had written into the prompt a dead end: signing
 * rounds, exports, Slack, closing a form on a date. Writing all of them into
 * the prompt would have doubled a prompt every turn already pays for, to
 * answer questions most turns never ask.
 *
 * So the knowledge lives in `client/data/capabilities.js`, built into
 * `resources/data/capability-manifest.json` with every UI label it quotes
 * resolved against the interface, and this class picks from it per turn. The
 * owner's message — and the one before it, so "and how do I add a CC?" still
 * lands on signing — is matched against each entry's real phrasings, summary
 * and keywords. The few closest entries are given to the model in full; every
 * other one as a single line, so the model knows the capability exists and can
 * say so without inventing its steps.
 *
 * Matching is deterministic word overlap, weighted by how rare a word is across
 * the manifest. Hebrew is normalised the way a person reads it rather than the
 * way it is typed: final letters, niqqud, gershayim, and the one-letter
 * prefixes (ו, ה, ב, ל, מ, ש, כ) that make "בסבב", "לסבב" and "סבב" three
 * different strings to a computer and one word to an owner.
 *
 * Each entry is resolved for this owner before it is shown. A capability their
 * plan or installation does not have is described as exactly that — never as a
 * screen to go and find, which would only show them an upgrade notice.
 */
final class ProductKnowledge
{
    /** As `dashboard.workspace.plan_badge` writes them (`ProductKnowledgeTest` holds the two together). */
    public const PLAN_NAMES = 'חינמי (Free), לייט (Lite), בייסיק (Basic), פרו (Pro), ללא הגבלה (Unlimited)';

    /**
     * Where the plan's numeric limits ride inside `generation_params`, for
     * gates such as "custom domains: more than zero on this plan".
     */
    public const PARAM_LIMITS = 'plan_limits';

    /** Entries given to the model in full. */
    public const MAX_SELECTED = 3;

    /**
     * The weakest match worth a full entry.
     *
     * A single rare word shared with an entry clears it; two common ones do
     * not. Below it, the index line is enough: the model knows the capability
     * exists, and an owner who asks about it by name gets the full entry on
     * that turn.
     */
    private const MIN_SCORE = 3.0;

    /** A runner-up must score at least this share of the best match to be included. */
    private const RELATIVE_FLOOR = 0.5;

    /**
     * Added, in full, for a message that is one of an entry's own phrasings;
     * scaled down for a near one, and nothing below half its words.
     */
    private const PHRASE_BONUS = 3.0;

    /** How many meaningful words a question about one feature usually has. */
    private const QUESTION_WORDS = 6;

    /** Weight of the owner's previous message against the current one. */
    private const HISTORY_WEIGHT = 0.6;

    private const HEBREW_PREFIXES = ['ו', 'ה', 'ב', 'ל', 'מ', 'ש', 'כ'];

    /**
     * Words whose ending belongs to the word. Without its ת, "חותמת", the
     * company stamp, would be "חותם", the person signing, whom every signing
     * entry mentions, and a question about stamps would weigh no more than
     * one about signing.
     */
    private const WHOLE_WORDS = ['חותמת', 'חותמות'];

    private const HEBREW_DOUBLE_PREFIXES = ['וה', 'וב', 'ול', 'ומ', 'וש', 'וכ', 'שה', 'שב', 'של', 'שמ', 'מה', 'כש', 'לה', 'בה', 'כה', 'מש'];

    /**
     * Words that say nothing about which capability is meant: how a question
     * is asked, not what it is about. "טופס" is here too — nearly every
     * question mentions the form.
     */
    private const STOP_WORDS = [
        'איך', 'מה', 'את', 'של', 'עם', 'על', 'זה', 'זו', 'זאת', 'אני', 'לי', 'יש', 'אין', 'אפשר', 'לא', 'כן',
        'או', 'גם', 'רק', 'כל', 'אם', 'הוא', 'היא', 'הם', 'הן', 'אנחנו', 'אתה', 'את', 'אתם', 'שלי', 'שלך', 'שלו',
        'שלה', 'שלנו', 'שלכם', 'הזה', 'הזו', 'הזאת', 'האלה', 'אחד', 'אחת', 'עוד', 'כמו', 'כדי', 'איפה', 'מתי',
        'למה', 'האם', 'צריך', 'צריכה', 'רוצה', 'רוצים', 'יכול', 'יכולה', 'יכולים', 'לעשות', 'עושים', 'להיות',
        'היה', 'יהיה', 'בבקשה', 'תודה', 'טוב', 'אז', 'אבל', 'כי', 'אחרי', 'לפני', 'בין', 'דרך', 'אותו', 'אותה',
        'אותם', 'שם', 'פה', 'כאן', 'כך', 'ככה', 'הכל', 'הכול', 'משהו', 'מישהו', 'אצלי', 'אצלנו', 'לנו', 'לו', 'לה',
        'להם', 'לכם', 'בו', 'בה', 'בהם', 'ממני', 'אליי', 'אלי', 'אליו', 'ואז', 'שאני', 'שאפשר', 'טופס', 'הטופס',
        'בטופס', 'לטופס', 'מהטופס', 'טפסים', 'הטפסים', 'פורמי', 'formy', 'form', 'forms', 'the', 'a', 'an', 'to',
        'of', 'in', 'on', 'for', 'and', 'or', 'is', 'are', 'can', 'do', 'does', 'how', 'what', 'where', 'my', 'i',
        'it', 'this', 'that', 'with', 'me', 'you', 'be', 'by', 'from', 'when', 'there', 'is', 'which', 'should',
        'יותר', 'פחות', 'עדיין', 'כבר', 'מתוך', 'בשביל', 'בלבד', 'ממש', 'מאוד', 'עכשיו', 'היום', 'שוב', 'ביותר',
        'אפילו', 'אולי', 'בעצם', 'למשל', 'כלומר', 'יחד', 'ביחד', 'הרבה', 'קצת', 'כמה', 'תמיד', 'שום', 'בכל',
        'לכל', 'שלא', 'הכי', 'איזה', 'איזו', 'אילו', 'אלה', 'אלו', 'אותי', 'אותנו', 'עליו', 'עליה', 'עלי', 'אצל',
        'עד', 'כאשר', 'אשר', 'לגבי', 'בלי', 'ללא', 'חוץ', 'מלבד', 'אחר', 'אחרת', 'אחרים', 'טובה', 'גדול', 'קטן',
        'חדש', 'שאלה', 'תגיד', 'תגידו', 'תסביר', 'תסבירו', 'לדעת', 'יודע', 'יודעת', 'רציתי', 'בא', 'באה',
    ];

    /**
     * Forms of the same verb or noun that share no prefix or ending a stemmer
     * could find: "מחקתי" and "מחיקה", "תזכיר" and "תזכורת", "ייסגר" and
     * "סגירה". Owners write the verb, entries are written with the noun, and
     * without this a question phrased one way misses the entry phrased the
     * other. Each form also counts as its lemma, on both sides.
     *
     * Deliberately short, and deliberately free of words with a second
     * meaning in this product: "מזכירה" is a secretary as often as it is a
     * reminder, "עורך" is a lawyer before it is an editor, and "חותמת" is the
     * company stamp a signer adds before it is "she signs".
     *
     * @var array<string, list<string>>
     */
    private const LEMMAS = [
        '~מחיקה' => ['מחקתי', 'מחקנו', 'מחקת', 'מחקו', 'למחוק', 'מוחקים', 'מוחק', 'מוחקת', 'נמחק', 'נמחקה', 'נמחקו', 'מחיקה', 'מחיקת', 'ימחק', 'תמחק', 'למחיקה'],
        '~שחזור' => ['לשחזר', 'שחזור', 'משחזרים', 'משחזר', 'שחזרתי', 'לשחזור', 'להחזיר', 'מחזירים', 'להשיב', 'לשחזרו'],
        '~תזכורת' => ['תזכורת', 'תזכורות', 'תזכיר', 'יזכיר', 'להזכיר', 'מזכירים', 'ותזכיר', 'שתזכיר', 'שיזכיר', 'תזכירו'],
        '~הזמנה' => ['להזמין', 'מזמינים', 'מזמין', 'הזמנה', 'הזמנת', 'הזמנות', 'להזמנה'],
        '~חתימה' => ['חתימה', 'חתימות', 'חתימת', 'לחתום', 'חותם', 'חותמים', 'חתם', 'חתמה', 'חתמו', 'יחתום', 'תחתום', 'נחתם', 'נחתמה', 'החתמה', 'להחתים', 'מחתימים', 'שיחתום', 'שחותם'],
        '~סגירה' => ['לסגור', 'סוגרים', 'סוגר', 'סגירה', 'סגירת', 'ייסגר', 'יסגר', 'תיסגר', 'נסגר', 'נסגרה', 'סגור', 'סגורה', 'שייסגר', 'שיסגר'],
        '~ייצוא' => ['ייצוא', 'לייצא', 'מייצאים', 'מייצא', 'יצוא', 'לייצוא'],
        '~הורדה' => ['להוריד', 'מורידים', 'מוריד', 'הורדה', 'הורדת', 'להורדה'],
        '~חיבור' => ['לחבר', 'מחברים', 'חיבור', 'חיבורים', 'מתחבר', 'להתחבר', 'מחובר', 'מחוברת', 'לחיבור'],
        '~שליחה' => ['לשלוח', 'שולחים', 'שולח', 'שולחת', 'שליחה', 'שליחת', 'נשלח', 'נשלחה', 'ישלח', 'תשלח', 'שלחתי', 'שישלח', 'שתשלח'],
        '~פרסום' => ['לפרסם', 'מפרסמים', 'מפרסם', 'פרסום', 'פורסם', 'פורסמה', 'לפרסום'],
        '~עריכה' => ['לערוך', 'עורכים', 'עריכה', 'עריכת', 'יערוך', 'תערוך', 'נערך', 'שיערוך'],
        '~ביטול' => ['לבטל', 'מבטלים', 'ביטול', 'בוטל', 'לביטול'],
        '~שכפול' => ['לשכפל', 'משכפלים', 'שכפול', 'שכפלתי', 'להעתיק', 'מעתיק', 'מעתיקים', 'העתקתי'],
        '~הטמעה' => ['להטמיע', 'מטמיעים', 'הטמעה', 'הטמעת', 'מוטמע', 'embed'],
        '~העלאה' => ['להעלות', 'מעלים', 'העלאה', 'העלאת', 'העליתי', 'שמעלים'],
        '~צפייה' => ['צפו', 'צפיות', 'צפייה', 'צופים', 'נכנסו', 'כניסות', 'ביקורים', 'ביקרו'],
    ];

    /** @var array<string, string>|null surface form => lemma */
    private static ?array $lemmaOf = null;

    private static ?array $manifest = null;

    /** @var array<string, array<string, true>>|null entry id => normalised vocabulary */
    private static ?array $vocabulary = null;

    /** @var array<string, int>|null word => number of entries using it */
    private static ?array $documentFrequency = null;

    /** @var array<string, true>|null every word the manifest's phrasings use */
    private static ?array $surface = null;

    /**
     * Entries the assistant can answer from: those carrying knowledge. An
     * entry without it is one the prompt's core already covers.
     *
     * @return array<string, array> id => entry
     */
    public static function entries(): array
    {
        $entries = [];
        foreach (self::manifest()['capabilities'] ?? [] as $entry) {
            if (is_array($entry) && is_string($entry['id'] ?? null) && is_string($entry['knowledge'] ?? null)
                && trim($entry['knowledge']) !== '') {
                $entries[$entry['id']] = $entry;
            }
        }

        return $entries;
    }

    /**
     * Every capability that can be matched: those with knowledge, and the
     * ones the prompt's core already answers. The core ones are matched so
     * they can win — a question about per-client prefill is answered by the
     * prompt itself, and should not drag in whatever knowledge entry shares
     * a few of its words.
     *
     * @return array<string, array> id => entry
     */
    private static function searchable(): array
    {
        $entries = [];
        foreach (self::manifest()['capabilities'] ?? [] as $entry) {
            if (is_array($entry) && is_string($entry['id'] ?? null)) {
                $entries[$entry['id']] = $entry;
            }
        }

        return $entries;
    }

    /**
     * Every plan feature a gate or extra names, so the entitlements resolved
     * for a turn are guaranteed to contain them — `allowsFeature()` reads an
     * unresolved feature as available.
     *
     * @return list<string>
     */
    public static function features(): array
    {
        return self::conditions('feature');
    }

    /** @return list<string> */
    public static function deployments(): array
    {
        return self::conditions('deployment');
    }

    /** @return list<string> */
    public static function limits(): array
    {
        return self::conditions('limit');
    }

    /**
     * The entries that best match what the owner wrote, best first.
     *
     * @param  array<int, array{role?: string, content?: mixed}>  $history
     * @return list<string> entry ids
     */
    public static function select(string $message, array $history = []): array
    {
        $scores = self::scores($message, $history);
        $top = reset($scores);
        if ($top === false || $top < self::MIN_SCORE) {
            return [];
        }

        $knowledge = self::entries();
        $selected = [];
        foreach ($scores as $id => $score) {
            if (count($selected) >= self::MAX_SELECTED || $score < max(self::MIN_SCORE, $top * self::RELATIVE_FLOOR)) {
                break;
            }
            if (isset($knowledge[$id])) {
                $selected[] = (string) $id;
            }
        }

        return $selected;
    }

    /**
     * How well each entry matches what the owner wrote, best first; entries
     * that share nothing with it are left out.
     *
     * Two signals, added. Word overlap, each shared word weighted by how rare
     * it is across the manifest, finds the entry about the thing named. Then
     * an entry with a real phrasing close to the whole message — most of its
     * words in the message — gets a bonus, because "איפה הקישור לטופס?" is
     * made entirely of common words and is still exactly one question.
     *
     * @param  array<int, array{role?: string, content?: mixed}>  $history
     * @return array<string, float>
     */
    public static function scores(string $message, array $history = []): array
    {
        $entries = self::searchable();
        $query = self::weightedQuery($message, $history);
        if (self::entries() === [] || $query === []) {
            return [];
        }

        $vocabulary = self::vocabulary();
        $frequency = self::documentFrequency();
        $count = count($entries);
        $current = self::stemSet(self::tokens($message));

        $scores = [];
        foreach ($vocabulary as $id => $words) {
            $score = 0.0;
            foreach ($query as $word => $weight) {
                $variants = self::variants($word);
                $matched = false;
                foreach ($variants as $variant) {
                    if (isset($words[$variant])) {
                        $matched = true;
                        break;
                    }
                }
                if (! $matched) {
                    continue;
                }
                // Weighted by the word's commonest form across the manifest,
                // not by whichever form happened to match: "רואה" is a rare
                // string and a common word, and scoring the string let one
                // entry that happened to contain it win "where do I see my
                // responses?".
                $rarest = INF;
                foreach ($variants as $variant) {
                    $rarest = min($rarest, log(($count + 1) / (($frequency[$variant] ?? 0) + 0.5)));
                }
                $score += $weight * max(0.0, $rarest);
            }

            // A long message shares a few words with most entries by chance.
            // Damped by its length, so a paragraph about the form's own
            // questions does not outscore a short question about a feature.
            $score /= max(1.0, sqrt(count($query) / self::QUESTION_WORDS));
            $score += self::PHRASE_BONUS * self::closestAsk($entries[$id], $current);

            if ($score > 0) {
                $scores[(string) $id] = $score;
            }
        }

        arsort($scores);

        return $scores;
    }

    /**
     * The knowledge block for this turn: the selected entries in full, then a
     * one-line index of everything else, each resolved for this owner.
     *
     * @param  array<int, array{role?: string, content?: mixed}>  $history
     */
    public static function render(string $message, array $history, array $params): string
    {
        $entries = self::entries();
        if ($entries === []) {
            return '- (No further capabilities are listed for this turn.)';
        }

        $selected = self::select($message, $history);

        $lines = [];
        if ($selected !== []) {
            $lines[] = '- Chosen for this message from Formy\'s capability list by the words it uses, each already resolved for this owner\'s plan and installation. Use one only when the message is actually about it; a request to change the form usually needs none of them:';
            foreach ($selected as $id) {
                $lines[] = '  - [' . $id . '] ' . self::resolve($entries[$id], $params);
            }
        }

        $lines[] = '- Everything else in that list, by name, grouped by part of the product. Asked about one of these, say it exists, in the words its name gives, and that you can walk them through it if they ask about it directly; never describe its screens, steps or limits from the name alone:';
        $areas = [];
        foreach ($entries as $id => $entry) {
            if (in_array($id, $selected, true)) {
                continue;
            }
            $areas[(string) ($entry['area'] ?? 'other')][] = $id . self::unavailability($entry, $params);
        }
        foreach ($areas as $area => $ids) {
            $lines[] = '  - ' . $area . ': ' . implode(', ', $ids);
        }
        // The entries name plans in English; the owner reads them in Hebrew,
        // as the pricing page and the plan badge write them.
        $lines[] = '- When you name a plan, use its Hebrew name: ' . self::PLAN_NAMES . '.';

        return implode("\n", $lines);
    }

    /**
     * One entry's knowledge as it holds for this owner.
     *
     * The first closed gate replaces everything: a capability the owner does
     * not have is described only as unavailable, with what would change that.
     * Extras then add the paragraphs that depend on one condition each.
     *
     * @param  array<string, mixed>  $params  the turn's generation params
     */
    public static function resolve(array $entry, array $params): string
    {
        foreach ($entry['gates'] ?? [] as $gate) {
            if (is_array($gate) && ! self::holds($gate, $params)) {
                return self::inline((string) ($gate['closed'] ?? ''));
            }
        }

        $parts = [self::inline((string) $entry['knowledge'])];
        foreach ($entry['extras'] ?? [] as $extra) {
            if (! is_array($extra)) {
                continue;
            }
            $text = self::holds($extra, $params) ? ($extra['open'] ?? null) : ($extra['closed'] ?? null);
            if (is_string($text) && trim($text) !== '') {
                $parts[] = self::inline($text);
            }
        }

        return implode(' ', $parts);
    }

    /**
     * Every text an entry can render, whatever the owner's plan: for checks
     * that must hold of all of them, such as the labels they quote.
     *
     * @return list<string>
     */
    public static function allTexts(): array
    {
        $texts = [];
        foreach (self::entries() as $entry) {
            $texts[] = (string) $entry['knowledge'];
            foreach ($entry['gates'] ?? [] as $gate) {
                $texts[] = (string) ($gate['closed'] ?? '');
            }
            foreach ($entry['extras'] ?? [] as $extra) {
                $texts[] = (string) ($extra['open'] ?? '');
                $texts[] = (string) ($extra['closed'] ?? '');
            }
        }

        return array_values(array_filter($texts, static fn (string $text): bool => trim($text) !== ''));
    }

    /** Forget the cached manifest; for tests that swap it. */
    public static function flush(): void
    {
        self::$manifest = null;
        self::$vocabulary = null;
        self::$documentFrequency = null;
        self::$surface = null;
    }

    /**
     * Whether one gate or extra holds for this owner.
     *
     * A plan feature is read the way every other AI path reads it, so an
     * absent plan context allows everything; a deployment switch fails
     * closed, because "not running here" is never something to assume away;
     * a plan limit allows the capability while it is above zero or unlimited.
     *
     * @param  array<string, mixed>  $params
     */
    public static function holds(array $condition, array $params): bool
    {
        if (is_string($condition['feature'] ?? null)) {
            return GeneratedFormCapabilities::fromParams($params)->allowsFeature($condition['feature']);
        }
        if (is_string($condition['deployment'] ?? null)) {
            return ProductAvailability::fromParams($params)[$condition['deployment']] ?? false;
        }
        if (is_string($condition['limit'] ?? null)) {
            $limits = is_array($params[self::PARAM_LIMITS] ?? null) ? $params[self::PARAM_LIMITS] : [];
            if (! array_key_exists($condition['limit'], $limits)) {
                return true;
            }
            $value = $limits[$condition['limit']];

            return $value === null || (is_numeric($value) && (float) $value > 0);
        }

        return true;
    }

    /**
     * How the index marks an entry this owner cannot use, so a capability
     * seen only by name is never offered as something to go and set up.
     *
     * @param  array<string, mixed>  $params
     */
    private static function unavailability(array $entry, array $params): string
    {
        foreach ($entry['gates'] ?? [] as $gate) {
            if (is_array($gate) && ! self::holds($gate, $params)) {
                return is_string($gate['deployment'] ?? null)
                    ? ' (not available on this installation)'
                    : ' (not on this owner\'s plan)';
            }
        }

        return '';
    }

    /**
     * The owner's words, each weighted: the current message in full, the
     * previous owner message at a discount, so a follow-up that names nothing
     * ("ואיך מוסיפים עוד אחד?") stays on the subject it follows.
     *
     * @return array<string, float>
     */
    private static function weightedQuery(string $message, array $history): array
    {
        $weights = [];
        foreach (self::tokens($message) as $word) {
            $weights[] = [$word, 1.0];
        }

        for ($i = count($history) - 1; $i >= 0; $i--) {
            $turn = $history[$i] ?? null;
            if (! is_array($turn) || ($turn['role'] ?? null) === 'assistant' || ! is_string($turn['content'] ?? null)) {
                continue;
            }
            foreach (self::tokens($turn['content']) as $word) {
                $weights[] = [$word, self::HISTORY_WEIGHT];
            }
            break;
        }

        // One vote per word, however it was inflected: "ערכים" and "הערכים"
        // in one sentence are one subject, not two.
        $query = [];
        $seen = [];
        foreach ($weights as [$word, $weight]) {
            $stem = array_key_first(self::stemSet([$word])) ?? $word;
            if (isset($seen[$stem]) && $query[$seen[$stem]] >= $weight) {
                continue;
            }
            if (isset($seen[$stem])) {
                unset($query[$seen[$stem]]);
            }
            $seen[$stem] = $word;
            $query[$word] = $weight;
        }

        return $query;
    }

    /** @return array<string, array<string, true>> */
    private static function vocabulary(): array
    {
        if (self::$vocabulary !== null) {
            return self::$vocabulary;
        }

        $vocabulary = [];
        foreach (self::searchable() as $id => $entry) {
            $words = [];
            foreach (self::tokens(self::document($entry)) as $word) {
                foreach (self::variants($word) as $variant) {
                    $words[$variant] = true;
                }
            }
            $vocabulary[$id] = $words;
        }

        return self::$vocabulary = $vocabulary;
    }

    /** @return array<string, int> */
    private static function documentFrequency(): array
    {
        if (self::$documentFrequency !== null) {
            return self::$documentFrequency;
        }

        $frequency = [];
        foreach (self::vocabulary() as $words) {
            foreach (array_keys($words) as $word) {
                $frequency[$word] = ($frequency[$word] ?? 0) + 1;
            }
        }

        return self::$documentFrequency = $frequency;
    }

    /**
     * How much of the closest real phrasing of an entry the message covers,
     * from 0 to 1: the share of that phrasing's words found in the message,
     * counted only from half up. "איפה אני רואה את התגובות" against the ask
     * "איפה רואים את התגובות לטופס" is most of it; a message sharing one word
     * with an ask is none of it.
     *
     * @param  array<string, true>  $message  the message's stems
     */
    private static function closestAsk(array $entry, array $message): float
    {
        if ($message === []) {
            return 0.0;
        }

        $best = 0.0;
        foreach (array_merge(self::strings($entry['asks']['he'] ?? []), self::strings($entry['asks']['en'] ?? [])) as $ask) {
            $words = self::stemSet(self::tokens($ask));
            if ($words === []) {
                continue;
            }
            $covered = count(array_intersect_key($words, $message)) / count($words);
            $best = max($best, $covered);
        }

        return $best < 0.5 ? 0.0 : ($best - 0.5) * 2;
    }

    /**
     * Each word reduced to its shortest form, for comparing phrasings.
     *
     * @param  list<string>  $tokens
     * @return array<string, true>
     */
    private static function stemSet(array $tokens): array
    {
        $stems = [];
        foreach ($tokens as $token) {
            $variants = self::variants($token);
            // A lemma is the one form every spelling of the word shares.
            $lemma = current(array_filter($variants, static fn (string $variant): bool => str_starts_with($variant, '~')));
            if ($lemma === false) {
                usort($variants, static fn (string $a, string $b): int => mb_strlen($a) <=> mb_strlen($b));
                $lemma = $variants[0] ?? $token;
            }
            $stems[$lemma] = true;
        }

        return $stems;
    }

    /**
     * Words as they are compared: lower case, without niqqud or punctuation,
     * final letters made ordinary, stop words gone.
     *
     * @return list<string>
     */
    public static function tokens(string $text): array
    {
        $text = mb_strtolower($text);
        $text = preg_replace('/[\x{0591}-\x{05C7}]/u', '', $text) ?? $text;
        // Gershayim and geresh join an abbreviation rather than split it:
        // דוא"ל is one word, and so is ת״ז.
        $text = preg_replace('/(?<=[\x{05D0}-\x{05EA}])["\x{05F4}\x{05F3}\'\x{2019}](?=[\x{05D0}-\x{05EA}])/u', '', $text) ?? $text;
        $text = strtr($text, ['ך' => 'כ', 'ם' => 'מ', 'ן' => 'נ', 'ף' => 'פ', 'ץ' => 'צ']);
        $text = preg_replace('/[^\p{L}\p{N}]+/u', ' ', $text) ?? $text;

        $stop = array_flip(array_map(
            static fn (string $word): string => strtr($word, ['ך' => 'כ', 'ם' => 'מ', 'ן' => 'נ', 'ף' => 'פ', 'ץ' => 'צ']),
            self::STOP_WORDS,
        ));

        $tokens = [];
        foreach (preg_split('/\s+/u', trim($text)) ?: [] as $word) {
            if ($word === '' || isset($stop[$word]) || mb_strlen($word) < 2) {
                continue;
            }
            $tokens[$word] = true;
        }

        return array_keys($tokens);
    }

    /**
     * The forms of a word worth matching: as written, without a leading
     * prefix letter or two, and without a plural or construct ending. English
     * loses a trailing s.
     *
     * A prefix is only taken off when what remains is a word the manifest
     * itself uses: "בסבב" becomes "סבב", while "שולח" stays whole rather than
     * becoming "ולח", which is not a word at all and would match nonsense.
     * Endings are taken off unconditionally, since they are removed the same
     * way on both sides and leave a stem rather than a word. Every variant
     * keeps at least three letters.
     *
     * @return list<string>
     */
    public static function variants(string $word): array
    {
        if (preg_match('/[\x{05D0}-\x{05EA}]/u', $word) !== 1) {
            $variants = [$word];
            if (mb_strlen($word) >= 4 && str_ends_with($word, 's')) {
                $variants[] = mb_substr($word, 0, -1);
            }
            if (($lemma = self::lemmaOf($word)) !== null) {
                $variants[] = $lemma;
            }

            return $variants;
        }

        $known = self::surfaceWords();
        $stems = [$word];
        $lemma = self::lemmaOf($word);
        $length = mb_strlen($word);
        if ($length >= 5 && in_array(mb_substr($word, 0, 2), self::HEBREW_DOUBLE_PREFIXES, true)
            && isset($known[mb_substr($word, 2)])) {
            $stems[] = mb_substr($word, 2);
        }
        if ($length >= 4 && in_array(mb_substr($word, 0, 1), self::HEBREW_PREFIXES, true)
            && isset($known[mb_substr($word, 1)])) {
            $stems[] = mb_substr($word, 1);
        }

        $whole = array_intersect($stems, self::WHOLE_WORDS) !== [];
        $variants = [];
        foreach ($stems as $stem) {
            $variants[] = $stem;
            if ($whole) {
                continue;
            }
            $stemLength = mb_strlen($stem);
            if ($stemLength >= 5 && in_array(mb_substr($stem, -2), ['ימ', 'ות'], true)) {
                $variants[] = mb_substr($stem, 0, -2);
            }
            if ($stemLength >= 4 && in_array(mb_substr($stem, -1), ['ה', 'ת'], true)) {
                $variants[] = mb_substr($stem, 0, -1);
            }
        }

        foreach ($stems as $stem) {
            $lemma ??= self::lemmaOf($stem);
        }
        if ($lemma !== null) {
            $variants[] = $lemma;
        }

        return array_values(array_unique(array_filter(
            $variants,
            static fn (string $variant): bool => mb_strlen($variant) >= 3,
        )));
    }

    /** The lemma a form of a word belongs to, or null. */
    private static function lemmaOf(string $word): ?string
    {
        if (self::$lemmaOf === null) {
            self::$lemmaOf = [];
            foreach (self::LEMMAS as $lemma => $forms) {
                foreach ($forms as $form) {
                    self::$lemmaOf[strtr($form, ['ך' => 'כ', 'ם' => 'מ', 'ן' => 'נ', 'ף' => 'פ', 'ץ' => 'צ'])] = $lemma;
                }
            }
        }

        return self::$lemmaOf[$word] ?? null;
    }

    /**
     * Every word the manifest's phrasings use, as written: the dictionary a
     * prefix is checked against before it is taken off.
     *
     * @return array<string, true>
     */
    private static function surfaceWords(): array
    {
        if (self::$surface !== null) {
            return self::$surface;
        }

        $words = [];
        foreach (self::searchable() as $entry) {
            foreach (self::tokens(self::document($entry)) as $word) {
                $words[$word] = true;
            }
        }

        return self::$surface = $words;
    }

    /** The text an entry is found by. */
    private static function document(array $entry): string
    {
        return implode(' ', array_merge(
            self::strings($entry['asks']['he'] ?? []),
            self::strings($entry['asks']['en'] ?? []),
            self::strings($entry['keywords']['he'] ?? []),
            self::strings($entry['keywords']['en'] ?? []),
            [(string) ($entry['summary']['he'] ?? ''), (string) ($entry['summary']['en'] ?? '')],
        ));
    }

    /** @return list<string> */
    private static function conditions(string $kind): array
    {
        $found = [];
        foreach (self::entries() as $entry) {
            foreach (array_merge($entry['gates'] ?? [], $entry['extras'] ?? []) as $condition) {
                if (is_array($condition) && is_string($condition[$kind] ?? null)) {
                    $found[$condition[$kind]] = true;
                }
            }
        }

        return array_keys($found);
    }

    private static function manifest(): array
    {
        if (self::$manifest !== null) {
            return self::$manifest;
        }

        // Read relative to this class rather than through `resource_path()`:
        // the prompt that uses it is rendered by unit tests with no
        // application booted, and the file sits in the same place either way.
        $path = dirname(__DIR__, 4) . '/resources/data/capability-manifest.json';
        $decoded = is_file($path) ? json_decode((string) file_get_contents($path), true) : null;

        return self::$manifest = is_array($decoded) ? $decoded : [];
    }

    /** @return list<string> */
    private static function strings(mixed $values): array
    {
        return is_array($values) ? array_values(array_filter($values, 'is_string')) : [];
    }

    private static function inline(string $text): string
    {
        return trim(preg_replace('/\s+/u', ' ', $text) ?? $text);
    }
}
