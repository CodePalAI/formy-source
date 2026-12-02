<?php

namespace App\Service\Studio;

use App\Enums\SettingsKey;
use App\Models\Setting;
use Throwable;

/**
 * What a question names that its reading leaves out (the long-request
 * finding, October 23): «אילו טפסים של דמי אבטלה, דמי לידה, נכות כללית
 * מציעים פקס או דואר רשום, בלי וואטסאפ ובלי האתר האישי?» could be answered as
 * «142 טפסים מזכירים "בפקס"», every other condition gone without a word.
 *
 * Code compares what the request names with what its reading searches, and
 * the answer says what it left out («לא נכלל בחיפוש: …»). Named are: a quoted
 * wording; what it asks to be without («בלי X», «ללא X», «לא מזכירים X»); a
 * known field or way of sending («פקס», «דואר רשום», «מספר זהות»); the
 * library's own folders; and a short name listed between folders. Precision
 * first: a word is a condition only where the request plainly makes it one,
 * and a reading that searches any word of it, in either sense, covers it -
 * this says what was dropped, never whether it was read right.
 *
 * Off by default, switched without a deploy (`studio:coverage-guard --on`):
 * off, an answer is as it was.
 */
final class StudioCoverage
{
    public const QUOTED = 'quoted';

    public const WITHOUT = 'without';

    public const TERM = 'term';

    public const FOLDER = 'folder';

    public const LISTED = 'listed';

    /** The letters a Hebrew word carries in front of it: "ובפקס", "שבתיקיית". */
    private const PREFIX_LETTERS = 'ובכלמשה';

    /** Ways of sending and asking a form names that are not a field's wordings ({@see StudioWordings::FAMILIES}). */
    private const CHANNELS = ['דואר רשום', 'האתר האישי', 'אתר אישי', 'האזור האישי', 'אזור אישי', 'SMS', 'מסרון', 'דואר'];

    /** Field wordings too short or too common to be read as named: «למען» is not an address. */
    private const NOT_NAMED = ['מען', "טל'"];

    /** Says "without": the object follows. */
    private const WITHOUT_WORDS = ['בלי', 'ללא', 'מבלי', 'ובלי', 'וללא', 'ומבלי'];

    /** Says "not": the object counts only after a word of presence, or when it is a field or a folder. */
    private const NOT_WORDS = [
        'לא', 'ולא', 'שלא', 'ושלא', 'אין', 'ואין', 'שאין', 'ושאין',
        'אינו', 'אינה', 'אינם', 'אינן', 'שאינו', 'שאינה', 'שאינם', 'שאינן', 'ואינם', 'ואינן',
        'למעט', 'ולמעט', 'מלבד', 'ומלבד', 'חוץ', 'פרט',
    ];

    /** Words of presence: "לא מזכירים X", "שאין בהם X". */
    private const PRESENCE = [
        'מזכיר', 'מזכירה', 'מזכירים', 'מזכירות', 'מוזכר', 'מוזכרת', 'מוזכרים', 'מוזכרות', 'נזכר', 'נזכרת', 'נזכרים',
        'מופיע', 'מופיעה', 'מופיעים', 'מופיעות', 'כולל', 'כוללת', 'כוללים', 'כוללות',
        'כתוב', 'כתובה', 'כתובים', 'כתובות', 'רשום', 'רשומה', 'רשומים', 'רשומות',
        'מציע', 'מציעה', 'מציעים', 'מציעות', 'מבקש', 'מבקשת', 'מבקשים', 'מבקשות', 'דורש', 'דורשת', 'דורשים', 'דורשות',
        'מצוין', 'מצוינת', 'מצוינים', 'מצוינות', 'מצויין', 'מצויינים', 'נמצא', 'נמצאת', 'נמצאים', 'נמצאות', 'יש',
    ];

    /** Words between "without" and what it is without: "בלי שום אזכור של X", "בלי האפשרות לשלוח בX". */
    private const FILLER = [
        'את', 'בהם', 'בהן', 'בו', 'בה', 'שם', 'עוד', 'עדיין', 'כבר', 'גם', 'שום', 'כל', 'אף',
        'אזכור', 'אזכורים', 'הזכרה', 'של', 'מילה', 'המילה', 'המילים', 'ביטוי', 'הביטוי', 'ניסוח', 'הניסוח',
        'אפשרות', 'האפשרות', 'אפשרויות', 'לשלוח', 'לפנות', 'להגיש', 'למסור', 'לצרף', 'לציין', 'ציון',
    ];

    /** What "without" is about when it is no condition: "בלי קשר לתיקייה", "ללא תלות ב…". */
    private const NOT_A_CONDITION = ['קשר', 'תלות', 'הבדל', 'להתחשב', 'התחשבות'];

    /** Where an object ends: a relative clause, the forms themselves, another condition. */
    private const OBJECT_ENDS = ['או', 'וגם', 'גם', 'אבל', 'אך', 'רק', 'בהם', 'בהן', 'בו', 'בה', 'בטופס', 'בטפסים', 'בטפסי'];

    /** Words before a folder's name that make it one: "בתיקיית אבטלה", "טפסי אבטלה", "טפסים של דמי אבטלה". */
    private const FOLDER_CUES = [
        'תיקיית', 'תיקייה', 'תיקיה', 'התיקייה', 'התיקיה', 'בתיקיית', 'בתיקייה', 'בתיקיה', 'מתיקיית', 'לתיקיית', 'ותיקיית',
        'תיקיות', 'בתיקיות', 'התיקיות', 'תחום', 'בתחום', 'מתחום', 'התחום', 'טפסי', 'טופסי', 'של',
    ];

    /** A single-word folder name said as a manner of speaking: "באופן כללי". */
    private const MANNER = ['באופן', 'בצורה', 'באורח'];

    /** A question's own words: never an item of a list. */
    private const QUESTION_WORDS = ['איזה', 'איזו', 'אילו', 'מה', 'מתי', 'כמה', 'איך', 'למה', 'מדוע', 'האם', 'איפה', 'היכן', 'מי'];

    /** Words that name nothing on their own: sharing one is no cover. */
    private const GENERIC = [
        'טופס', 'טפסים', 'הטופס', 'הטפסים', 'טפסי', 'מספר', 'דמי', 'את', 'של', 'על', 'עם', 'כל', 'גם', 'רק', 'או',
        'לא', 'בלי', 'ללא', 'עוד', 'עדיין', 'אשר', 'זה', 'זו', 'אלה', 'אילו', 'כמה', 'יש', 'אין',
    ];

    /** What a filter of the reading searches, in the words a request says it with: "בלי הטפסים בערבית" is the language filter. */
    private const FILTER_WORDS = [
        'language' => ['עברית', 'ערבית', 'אנגלית', 'שפה', 'שפות', 'hebrew', 'arabic', 'english'],
        'doc_type' => ['pdf', 'docx', 'doc', 'word', 'וורד'],
        'tagged' => ['נגיש', 'נגישה', 'נגישים', 'נגישות', 'מתויג', 'מתויגת', 'מתויגים', 'מתויגות', 'תיוג'],
        'has_old_logo' => ['לוגו', 'סמל'],
        'version_year_lte' => ['שנת', 'שנה', 'גרסה', 'גרסת', 'עודכן', 'עודכנו', 'מעודכן', 'מעודכנים'],
        'version_year_gte' => ['שנת', 'שנה', 'גרסה', 'גרסת', 'עודכן', 'עודכנו', 'מעודכן', 'מעודכנים'],
    ];

    /** Sentence marks that end a condition. */
    private const PUNCT = '/^[,.;:!?…()\[\]؟،؛\-–—]$/u';

    public static function on(): bool
    {
        try {
            return (Setting::get(SettingsKey::STUDIO_COVERAGE_GUARD)['on'] ?? false) === true;
        } catch (Throwable) {
            return false;
        }
    }

    /** Switches it on or off, saying who and when. */
    public static function switchTo(bool $on, ?string $by = null): void
    {
        Setting::set(SettingsKey::STUDIO_COVERAGE_GUARD, ['on' => $on, 'by' => $by, 'at' => now()->toIso8601String()]);
    }

    /** @return array{on: bool, by: ?string, at: ?string} */
    public static function state(): array
    {
        $state = (array) (Setting::get(SettingsKey::STUDIO_COVERAGE_GUARD) ?? []);

        return ['on' => ($state['on'] ?? false) === true, 'by' => $state['by'] ?? null, 'at' => $state['at'] ?? null];
    }

    /**
     * What the request names, in its order.
     *
     * @param  list<string>  $folders  the library's folders
     * @param  bool  $folderContext  the reading searches folders: a folder's one-word name counts too
     * @return list<array{kind: string, text: string, folder?: string}>
     */
    public static function named(string $request, array $folders, bool $folderContext = false): array
    {
        $text = StudioRequestText::normalize($request);
        $tokens = self::tokens($text);
        $taken = [];
        $items = [];

        // A quoted wording, unless "without" comes right before it (said with it, below).
        foreach ($tokens as $index => $token) {
            if ($token['type'] === 'quote') {
                $items[$index] = ['kind' => self::QUOTED, 'text' => $token['text']];
                $taken[$index] = true;
            }
        }

        // What the request is without.
        foreach ($tokens as $index => $token) {
            if ($token['type'] !== 'word' || isset($taken[$index])) {
                continue;
            }
            $without = in_array($token['text'], self::WITHOUT_WORDS, true);
            if (! $without && ! in_array($token['text'], self::NOT_WORDS, true)) {
                continue;
            }
            $object = self::object($tokens, $index + 1, $taken);
            if ($object === null) {
                continue;
            }
            [$start, $end, $presence] = $object;
            if ($tokens[$start]['type'] === 'quote') {
                $items[$start] = ['kind' => self::WITHOUT, 'text' => $tokens[$start]['text']];

                continue;
            }
            $words = array_map(static fn (int $at) => $tokens[$at]['text'], range($start, $end));
            if (in_array($words[0], self::NOT_A_CONDITION, true)) {
                continue;
            }
            if (! $without && ! $presence && ! self::isTerm($words) && self::folderOf($words, $folders) === null) {
                continue;
            }
            // "חוץ מוואטסאפ", "פרט לפקס": the word, without the letter that ties it on.
            if (in_array($token['text'], ['חוץ', 'פרט'], true) && preg_match('/^[מל](.{2,})$/u', $words[0], $bare) === 1) {
                $words[0] = $bare[1];
            }
            $items[$start] = ['kind' => self::WITHOUT, 'text' => implode(' ', $words)];
            foreach (range($start, $end) as $at) {
                $taken[$at] = true;
            }
        }

        // The library's folders, as their names are said.
        $mentions = self::folderMentions($tokens, $folders, $taken);
        $strong = collect($mentions)->contains(static fn (array $mention) => $mention['strong']);
        foreach ($mentions as $mention) {
            if (! $mention['strong'] && ! $strong && ! $folderContext) {
                continue;
            }
            $items[$mention['start']] = ['kind' => self::FOLDER, 'text' => $mention['name'], 'folder' => $mention['folder']];
            foreach (range($mention['start'], $mention['end']) as $at) {
                $taken[$at] = true;
            }
        }

        // Known fields and ways of sending, the longest wording first.
        foreach (self::vocabulary() as $wording) {
            $words = self::words($wording);
            $count = count($words);
            for ($index = 0; $index + $count <= count($tokens); $index++) {
                if (self::takenAny($taken, $index, $index + $count - 1) || ! self::matchesAt($tokens, $index, $words)) {
                    continue;
                }
                $said = array_map(static fn (int $at) => $tokens[$at]['text'], range($index, $index + $count - 1));
                // "ומספר טלפון" names "מספר טלפון": the "and" is the sentence's, "בפקס" stays as said.
                if (mb_strlen($said[0]) > mb_strlen($words[0]) && str_starts_with($said[0], 'ו')) {
                    $said[0] = mb_substr($said[0], 1);
                }
                $items[$index] = ['kind' => self::TERM, 'text' => implode(' ', $said)];
                foreach (range($index, $index + $count - 1) as $at) {
                    $taken[$at] = true;
                }
            }
        }

        // A short name listed with folders ("דמי אבטלה, דמי לידה, נכות כללית"): one of them.
        foreach (self::listedBetween($tokens, $items, $taken) as $start => $listed) {
            $items[$start] = $listed;
        }

        ksort($items);

        return array_values($items);
    }

    /**
     * The conditions the request names that the reading searches nothing of.
     *
     * @param  array<string, mixed>  $dsl  the reading's query
     * @param  list<string>  $folders  the library's folders
     * @param  list<string>  $scopeFolders  the folders the request was asked within: its selection's filter, or every selected form's folder when they share one
     * @return list<array{kind: string, text: string}>
     */
    public static function missing(string $request, array $dsl, array $folders, array $scopeFolders = []): array
    {
        $readingFolders = array_values(array_filter(array_map('strval', (array) (($dsl['filters'] ?? [])['folders'] ?? []))));
        $stems = [];
        foreach (self::phrases($dsl) as $phrase) {
            $stems = array_merge($stems, self::stemsOf($phrase));
        }
        foreach ($readingFolders as $folder) {
            $stems = array_merge($stems, self::stemsOf(self::leaf($folder)));
        }
        foreach (self::FILTER_WORDS as $filter => $words) {
            $value = ($dsl['filters'] ?? [])[$filter] ?? null;
            if ($value !== null && $value !== []) {
                $stems = array_merge($stems, ...array_map([self::class, 'stemsOf'], $words));
            }
        }
        $stems = array_flip($stems);

        $named = self::named($request, $folders, $readingFolders !== []);
        // A folder the reading searches that no named folder explains may be what a listed name meant ("דמי לידה" → "אמהות").
        $unexplained = count(array_filter($readingFolders, static fn (string $folder) => ! collect($named)->contains(
            static fn (array $item) => $item['kind'] === self::FOLDER && self::sameFolder($folder, $item['folder'])
        )));

        $missing = [];
        foreach ($named as $item) {
            $covered = match ($item['kind']) {
                self::FOLDER => collect([...$readingFolders, ...$scopeFolders])->contains(static fn (string $folder) => self::sameFolder($folder, $item['folder']))
                    || self::shares($item['text'], $stems),
                self::LISTED => self::shares($item['text'], $stems) || $unexplained-- > 0,
                default => self::shares($item['text'], $stems),
            };
            if (! $covered) {
                $missing[] = ['kind' => $item['kind'], 'text' => $item['text']];
            }
        }

        return $missing;
    }

    /**
     * The answer's line: «לא נכלל בחיפוש: תיקיית "אבטלה", "דואר רשום", בלי "וואטסאפ".»
     *
     * @param  list<array{kind: string, text: string}>  $missing
     */
    public static function sentence(array $missing, string $locale = 'he'): string
    {
        $parts = array_map(static fn (array $item) => match ($item['kind']) {
            self::FOLDER => trans('studio.chat.not_searched_folder', ['name' => $item['text']], $locale),
            self::WITHOUT => trans('studio.chat.not_searched_without', ['name' => $item['text']], $locale),
            default => trans('studio.chat.not_searched_term', ['name' => $item['text']], $locale),
        }, $missing);

        return trans('studio.chat.not_searched', ['items' => implode(', ', $parts)], $locale);
    }

    /**
     * Every wording the reading searches, in either sense, and how the
     * library's other language says it.
     *
     * @param  array<string, mixed>  $dsl
     * @return list<string>
     */
    private static function phrases(array $dsl): array
    {
        $phrases = [];
        $add = static function (mixed $item) use (&$phrases): void {
            if (! is_array($item)) {
                return;
            }
            if (is_string($item['phrase'] ?? null)) {
                $phrases[] = $item['phrase'];
            }
            foreach ((array) ($item['equivalents'] ?? []) as $equivalent) {
                if (is_string($equivalent['phrase'] ?? null)) {
                    $phrases[] = $equivalent['phrase'];
                }
            }
        };
        foreach ([...(array) ($dsl['all'] ?? []), ...(array) ($dsl['any'] ?? [])] as $item) {
            $add($item);
            if (is_array($item) && is_array($item['not'] ?? null)) {
                $add($item['not']);
            }
        }
        foreach ((array) ($dsl['variants_of'] ?? []) as $variant) {
            if (is_string($variant)) {
                $phrases[] = $variant;
            }
        }

        return $phrases;
    }

    /**
     * The request as words, sentence marks and quoted wordings, in order. A
     * quote opens at a word's start or after the letters a word carries
     * (ב"פקס"), never inside an acronym (דוא"ל, ת"ז, הח"מ).
     *
     * @return list<array{type: string, text: string}>
     */
    private static function tokens(string $text): array
    {
        preg_match_all('/(?<![\p{L}\p{N}"])([' . self::PREFIX_LETTERS . ']{0,3})"(.{1,200}?)"(?!\p{L})/u', $text, $quotes, PREG_OFFSET_CAPTURE | PREG_SET_ORDER);
        $spans = [];
        foreach ($quotes as $quote) {
            $inner = trim($quote[2][0]);
            if ($inner !== '') {
                $spans[] = ['start' => $quote[0][1], 'end' => $quote[0][1] + strlen($quote[0][0]), 'text' => $inner];
            }
        }

        preg_match_all('/[\p{L}\p{N}][\p{L}\p{N}"\'׳״\-]*[\p{L}\p{N}\'׳]|[\p{L}\p{N}]|[,.;:!?…()\[\]؟،؛–—]/u', $text, $words, PREG_OFFSET_CAPTURE);
        $tokens = [];
        foreach ($spans as $span) {
            $tokens[$span['start']] = ['type' => 'quote', 'text' => $span['text']];
        }
        foreach ($words[0] as [$word, $at]) {
            if (collect($spans)->contains(static fn (array $span) => $at >= $span['start'] && $at < $span['end'])) {
                continue;
            }
            $tokens[$at] = ['type' => preg_match(self::PUNCT, $word) === 1 ? 'punct' : 'word', 'text' => $word];
        }
        ksort($tokens);

        return array_values($tokens);
    }

    /**
     * What follows a "without" or a "not": up to three words, after the
     * words of presence and filler, until a sentence mark, another
     * condition or a relative clause.
     *
     * @param  list<array{type: string, text: string}>  $tokens
     * @param  array<int, true>  $taken
     * @return array{0: int, 1: int, 2: bool}|null  first and last token, and whether a word of presence came before them
     */
    private static function object(array $tokens, int $from, array $taken): ?array
    {
        $presence = false;
        $index = $from;
        while (isset($tokens[$index]) && $tokens[$index]['type'] === 'word'
            && (in_array($tokens[$index]['text'], self::PRESENCE, true) || in_array($tokens[$index]['text'], self::FILLER, true))) {
            $presence = $presence || in_array($tokens[$index]['text'], self::PRESENCE, true);
            $index++;
        }
        if (! isset($tokens[$index]) || isset($taken[$index]) && $tokens[$index]['type'] !== 'quote') {
            return null;
        }
        if ($tokens[$index]['type'] === 'quote') {
            return [$index, $index, $presence];
        }
        if ($tokens[$index]['type'] !== 'word' || self::endsObject($tokens[$index]['text'])) {
            return null;
        }

        $end = $index;
        while (isset($tokens[$end + 1]) && $end - $index < 2 && $tokens[$end + 1]['type'] === 'word' && ! isset($taken[$end + 1])
            && ! self::endsObject($tokens[$end + 1]['text']) && ! self::relative($tokens[$end + 1]['text'])) {
            $end++;
        }

        return [$index, $end, $presence];
    }

    /** A relative clause's first word: "שמזכירים", "שבהם" - not "שירות". */
    private static function relative(string $word): bool
    {
        if (! str_starts_with($word, 'ש') || mb_strlen($word) < 3) {
            return false;
        }
        $rest = mb_substr($word, 1);

        return in_array($rest, self::PRESENCE, true) || in_array($rest, self::FILLER, true) || in_array($word, self::NOT_WORDS, true);
    }

    /** A word before a folder's name that makes it one, with the letters it carries: "מטפסי", "ושל". */
    private static function isCue(string $word): bool
    {
        return in_array($word, self::FOLDER_CUES, true)
            || preg_match('/^[' . self::PREFIX_LETTERS . ']{1,2}(.{2,})$/u', $word, $bare) === 1 && in_array($bare[1], self::FOLDER_CUES, true);
    }

    private static function endsObject(string $word): bool
    {
        return in_array($word, self::OBJECT_ENDS, true) || in_array($word, self::WITHOUT_WORDS, true) || in_array($word, self::NOT_WORDS, true)
            || in_array($word, self::FOLDER_CUES, true) && $word !== 'של';
    }

    /**
     * Each place a folder of the library is named: its last part's words,
     * the first with the letters a word carries ("ובאבטלה"), the last a whole
     * word ("כללי" is not "כללית"). Strong when its name has two words or a
     * word before it says it is one ("בתיקיית", "טפסי", "של").
     *
     * @param  list<array{type: string, text: string}>  $tokens
     * @param  list<string>  $folders
     * @param  array<int, true>  $taken
     * @return list<array{start: int, end: int, name: string, folder: string, strong: bool}>
     */
    private static function folderMentions(array $tokens, array $folders, array $taken): array
    {
        $names = [];
        foreach ($folders as $folder) {
            $words = self::words(self::leaf((string) $folder));
            if ($words !== [] && mb_strlen(implode('', $words)) >= 3 && ! collect($words)->contains(static fn (string $word) => in_array($word, self::GENERIC, true) && count($words) === 1)) {
                $names[] = ['folder' => (string) $folder, 'words' => $words];
            }
        }
        // The longest name first: "דמי אבטלה לעצמאים" before "אבטלה".
        usort($names, static fn (array $a, array $b) => count($b['words']) <=> count($a['words']));

        $mentions = [];
        foreach ($names as $name) {
            $count = count($name['words']);
            for ($index = 0; $index + $count <= count($tokens); $index++) {
                if (self::takenAny($taken, $index, $index + $count - 1) || ! self::matchesAt($tokens, $index, $name['words'])) {
                    continue;
                }
                $before = array_map(static fn (int $at) => $tokens[$at]['text'] ?? '', [$index - 1, $index - 2]);
                if ($count === 1 && in_array($before[0], self::MANNER, true)) {
                    continue;
                }
                $mentions[] = [
                    'start' => $index,
                    'end' => $index + $count - 1,
                    'name' => implode(' ', $name['words']),
                    'folder' => $name['folder'],
                    'strong' => $count > 1 || collect($before)->contains(static fn (string $word) => self::isCue($word)),
                ];
                foreach (range($index, $index + $count - 1) as $at) {
                    $taken[$at] = true;
                }
            }
        }
        usort($mentions, static fn (array $a, array $b) => $a['start'] <=> $b['start']);

        return $mentions;
    }

    /**
     * A name of up to three words that is an item of a list of folders: after
     * a comma that follows a folder or another such name, up to the next
     * comma or a folder tied on with "ו" ("…אבטלה, דמי לידה, נכות כללית",
     * "…אבטלה, דמי לידה ונכות כללית"); or the list's last, tied on with "ו"
     * ("…אבטלה, נכות כללית ודמי לידה"). Never a question's own words ("…,
     * ובאיזה תאריך"), and never a word another rule took.
     *
     * @param  list<array{type: string, text: string}>  $tokens
     * @param  array<int, array{kind: string, text: string}>  $items
     * @param  array<int, true>  $taken
     * @return array<int, array{kind: string, text: string}>
     */
    private static function listedBetween(array $tokens, array $items, array $taken): array
    {
        if (! collect($items)->contains(static fn (array $item) => $item['kind'] === self::FOLDER)) {
            return [];
        }
        $comma = static fn (?array $token) => $token !== null && in_array($token['text'], [',', '،'], true);
        // Where each folder ends, and what starts where.
        $endsFolder = [];
        foreach ($items as $start => $item) {
            if ($item['kind'] === self::FOLDER) {
                $endsFolder[$start + count(self::words($item['text'])) - 1] = true;
            }
        }
        $isFolderAt = static fn (int $at) => isset($items[$at]) && $items[$at]['kind'] === self::FOLDER;

        $runs = [];
        $run = [];
        foreach ($tokens as $index => $token) {
            if ($token['type'] === 'word' && ! isset($taken[$index])) {
                $run[] = $index;

                continue;
            }
            if ($run !== []) {
                $runs[] = $run;
            }
            $run = [];
        }
        if ($run !== []) {
            $runs[] = $run;
        }

        $listed = [];
        $endsListed = [];
        foreach ($runs as $run) {
            $before = $run[0] - 1;
            $after = end($run) + 1;
            $words = array_map(static fn (int $at) => $tokens[$at]['text'], $run);
            $tied = preg_match('/^ו(.{2,})$/u', $words[0], $bare) === 1;
            if (count($run) > 3 || collect($words)->contains(static fn (string $word) => self::asks($word))) {
                continue;
            }

            $afterItem = $comma($tokens[$before] ?? null) && (isset($endsFolder[$before - 1]) || isset($endsListed[$before - 1]));
            $tiedToFolder = $tied && isset($endsFolder[$before]);
            $nextFolderTied = $isFolderAt($after) && str_starts_with($tokens[$after]['text'], 'ו') && $tokens[$after]['text'] !== explode(' ', $items[$after]['text'])[0];
            $last = $tied && (! isset($tokens[$after]) || $tokens[$after]['type'] === 'punct' && ! $comma($tokens[$after]));
            $listItem = ($afterItem && ($comma($tokens[$after] ?? null) || $nextFolderTied || $last))
                || ($tiedToFolder && ($comma($tokens[$after] ?? null) || $last));
            if (! $listItem) {
                continue;
            }
            if ($tied) {
                $words[0] = $bare[1];
            }
            if (collect($words)->every(static fn (string $word) => in_array($word, self::GENERIC, true) || in_array($word, self::PRESENCE, true))) {
                continue;
            }
            $listed[$run[0]] = ['kind' => self::LISTED, 'text' => implode(' ', $words)];
            $endsListed[end($run)] = true;
        }

        return $listed;
    }

    /** A question's own word, the letters it carries aside: "ובאיזה", "מתי". */
    private static function asks(string $word): bool
    {
        $bare = preg_replace('/^[' . self::PREFIX_LETTERS . ']{1,2}(?=\p{L}{2,})/u', '', $word);

        return in_array($word, self::QUESTION_WORDS, true) || in_array($bare, self::QUESTION_WORDS, true);
    }

    /** The field wordings and ways of sending, the longest first. */
    private static function vocabulary(): array
    {
        $wordings = array_merge(...array_values(StudioWordings::FAMILIES));
        $wordings = array_merge($wordings, array_keys(StudioWordings::BY_FAX), self::CHANNELS);
        $wordings = array_values(array_unique(array_diff($wordings, self::NOT_NAMED)));
        usort($wordings, static fn (string $a, string $b) => [count(self::words($b)), mb_strlen($b)] <=> [count(self::words($a)), mb_strlen($a)]);

        return $wordings;
    }

    /** Whether words begin with a field's wording or a way of sending. */
    private static function isTerm(array $words): bool
    {
        foreach (self::vocabulary() as $wording) {
            $wanted = self::words($wording);
            if (count($wanted) <= count($words) && self::matchesAt(array_map(static fn (string $word) => ['type' => 'word', 'text' => $word], $words), 0, $wanted)) {
                return true;
            }
        }

        return false;
    }

    /** The folder whose name words begin with, if any. */
    private static function folderOf(array $words, array $folders): ?string
    {
        foreach ($folders as $folder) {
            $wanted = self::words(self::leaf((string) $folder));
            if ($wanted !== [] && count($wanted) <= count($words) && self::matchesAt(array_map(static fn (string $word) => ['type' => 'word', 'text' => $word], $words), 0, $wanted)) {
                return (string) $folder;
            }
        }

        return null;
    }

    /**
     * Whether the tokens at `$index` say these words: the first with the
     * letters a Hebrew word carries, the rest as they are.
     *
     * @param  list<array{type: string, text: string}>  $tokens
     * @param  list<string>  $words
     */
    private static function matchesAt(array $tokens, int $index, array $words): bool
    {
        foreach ($words as $offset => $word) {
            $token = $tokens[$index + $offset] ?? null;
            if ($token === null || $token['type'] !== 'word') {
                return false;
            }
            $said = mb_strtolower($token['text']);
            $word = mb_strtolower($word);
            if ($said === $word) {
                continue;
            }
            if ($offset > 0 || mb_strlen($said) <= mb_strlen($word) || ! str_ends_with($said, $word)
                || preg_match('/^[' . self::PREFIX_LETTERS . ']{1,3}$/u', mb_substr($said, 0, mb_strlen($said) - mb_strlen($word))) !== 1) {
                return false;
            }
        }

        return true;
    }

    /** @param  array<int, true>  $taken */
    private static function takenAny(array $taken, int $from, int $to): bool
    {
        foreach (range($from, $to) as $at) {
            if (isset($taken[$at])) {
                return true;
            }
        }

        return false;
    }

    /** A wording's words, as the request's tokens are cut. */
    private static function words(string $text): array
    {
        preg_match_all('/[\p{L}\p{N}][\p{L}\p{N}"\'׳״\-]*[\p{L}\p{N}\'׳]|[\p{L}\p{N}]/u', $text, $words);

        return $words[0];
    }

    /** A folder's last part: "BTL-demo-library/אבטלה" → "אבטלה". */
    private static function leaf(string $folder): string
    {
        $parts = array_values(array_filter(explode('/', trim($folder, " /\t\n")), static fn (string $part) => trim($part) !== ''));

        return trim((string) end($parts));
    }

    private static function sameFolder(string $folder, string $named): bool
    {
        $folder = trim($folder, " /\t\n");
        $named = trim($named, " /\t\n");

        return $folder === $named || self::leaf($folder) === self::leaf($named)
            || str_starts_with($folder, $named . '/') || str_starts_with($named, $folder . '/');
    }

    /**
     * Whether any word of an item, the letters it carries in front aside,
     * is one the reading searches; a field's other wordings count as its own
     * ("ווטסאפ" covers "וואטסאפ").
     *
     * @param  array<string, int>  $stems
     */
    private static function shares(string $text, array $stems): bool
    {
        $own = self::stemsOf($text);
        if ($own === []) {
            return true;
        }
        foreach (StudioWordings::FAMILIES as $family) {
            $members = [];
            foreach ($family as $wording) {
                $members = array_merge($members, self::stemsOf($wording));
            }
            if (array_intersect($own, $members) !== []) {
                $own = array_merge($own, $members);
            }
        }

        return collect($own)->contains(static fn (string $stem) => isset($stems[$stem]));
    }

    /**
     * Each word of a text that names something, with the letters a Hebrew
     * word carries in front taken off: "ובפקס" → ובפקס, בפקס, פקס.
     *
     * @return list<string>
     */
    private static function stemsOf(string $text): array
    {
        $stems = [];
        foreach (self::words(StudioTextAnalyzer::canonical($text)) as $word) {
            $word = mb_strtolower(strtr($word, ['׳' => "'", '״' => '"']));
            if (mb_strlen($word) < 2 || in_array($word, self::GENERIC, true)) {
                continue;
            }
            $stems[] = $word;
            for ($cut = 1; $cut <= 3 && mb_strlen($word) - $cut >= 2; $cut++) {
                if (preg_match('/^[' . self::PREFIX_LETTERS . ']+$/u', mb_substr($word, 0, $cut)) !== 1) {
                    break;
                }
                $stem = mb_substr($word, $cut);
                if (! in_array($stem, self::GENERIC, true)) {
                    $stems[] = $stem;
                }
            }
        }

        return array_values(array_unique($stems));
    }
}
