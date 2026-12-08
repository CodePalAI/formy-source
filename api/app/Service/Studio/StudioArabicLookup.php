<?php

namespace App\Service\Studio;

use App\Enums\SettingsKey;
use App\Models\Setting;
use App\Models\Studio\StudioDocument;
use App\Service\AI\Prompts\Studio\StudioArabicLookupPrompt;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * The Arabic of a change's Hebrew names when nothing code knows gives it
 * one (R4 #1b): no pair in the workspace's profile, nothing the library
 * confirmed before, no equivalent the understanding proposed. One focused
 * call reads the Arabic of the forms that say the Hebrew name and copies how
 * they write it ({@see StudioArabicLookupPrompt}). Code keeps an Arabic name
 * only where a form prints it beside the Hebrew name it is said to be -
 * printed anywhere, a common word or another name the model swapped in
 * passed (the API review, October 23) - and the row it makes says it was
 * looked up (`looked_up`), for the person to review. Never another name's
 * Arabic either (`--try=404`, October 24: «מינהל הגמלאות» answered with
 * «مؤسسة التأمين الوطني», the institute's, printed with it in every header).
 * An answer is refused when:
 *  - it holds the Arabic a name the workspace knows already has (its
 *    profile, the request's own equivalents), unless the Hebrew name holds
 *    that name and the answer says more than its Arabic, or is that name,
 *    its letters in front and its spelling aside (`claimed`);
 *  - the workspace's forms with Arabic and Hebrew text - all of them,
 *    never only the change's scope; a Hebrew form under an Arabic
 *    letterhead too - print it without the Hebrew name (`printed_apart`),
 *    or the Hebrew name without it (`printed_alone`), beyond a slip of the
 *    text;
 *  - another name asked with it got the same answer (`shared`).
 * A refused name is "not found", for the person to type; a new name's
 * Arabic that holds another name's is never proposed either. A name no form prints
 * beside Arabic is not looked up at all. Never remembered: a name no
 * person has seen is never given to later plans and answers on its own;
 * each plan looks again. Never fatal: a lookup that fails leaves the change
 * without its Arabic row, as before.
 *
 * Off until it is switched on (`studio:arabic-lookup --on`, a setting, so
 * without a deploy): checked first against the real model on a library's
 * own names (`studio:arabic-lookup --try`, which keeps nothing).
 */
class StudioArabicLookup
{
    /** Forms read per name, and how much of each one's Arabic: its lines, each cut short. */
    private const FORMS = 4;

    private const FORM_CHARS = 1_500;

    private const PASSAGE_CHARS = 300;

    /** Lines either side of a line that says the Hebrew name. */
    private const NEAR = 3;

    /**
     * Forms an answer may be printed in without its Hebrew name, or the
     * Hebrew name without it - a name read off an image, a line cut
     * differently - before it is taken for another name's: this many, or a
     * tenth of the forms that print both ({@see APART_SHARE}), or for the
     * name without it a quarter ({@see ALONE_SHARE}), whichever is more.
     */
    private const ELSEWHERE = 2;

    /**
     * An Arabic name printed without its Hebrew one: the Hebrew side of a
     * form carries all of it, so beyond a tenth of the forms that print both
     * it is another name's («מינהל הגמלאות» answered with the institute's:
     * 36 apart against 76 together on 404).
     */
    private const APART_SHARE = 10;

    /**
     * A Hebrew name printed without its Arabic one: a form's Arabic is often
     * less than its Hebrew (a letterhead, a part translated), so up to a
     * quarter of the forms that print both is how a name printed everywhere
     * stands - the institute and its own Arabic: 22 alone against 112
     * together on 404, October 24 - and beyond it the Arabic of a name it
     * only stands beside (the institute answered with its administration's).
     */
    private const ALONE_SHARE = 4;

    /**
     * Hebrew letters a form with Arabic has before the lookup's guards read
     * it as saying Hebrew text: a form's code under an Arabic form («בל/360»)
     * is no Hebrew text; a Hebrew form under an Arabic letterhead is.
     */
    private const HEBREW_TEXT = 20;

    public function __construct(private StudioTextAnalyzer $analyzer)
    {
    }

    /**
     * @param  array<string, mixed>  $plan  a plan's Hebrew changes, before their Arabic rows
     * @param  array<string, string>  $texts  the forms the change was asked of
     * @param  list<array<string, mixed>>  $known  the equivalents already known (`of`, `language`, `phrase`, `role`)
     * @param  callable(StudioArabicLookupPrompt): array<string, mixed>  $ask  the call, as its path makes it
     * @return array{equivalents: list<array{of: string, language: string, phrase: string, role: string}>, trace: ?array<string, mixed>}
     */
    public function forPlan(int $workspaceId, array $plan, array $texts, array $known, callable $ask): array
    {
        if (! self::switchedOn()) {
            return ['equivalents' => [], 'trace' => null];
        }

        return $this->lookUp($workspaceId, self::pairs($plan), $texts, $known, $ask);
    }

    /**
     * The lookup itself, for the names given (each `find`, its `replace` and
     * the `morphology` it is matched in), whatever the switch says. Each
     * answer says the forms that print what was kept.
     *
     * @param  list<array{find: string, replace: string, morphology: string}>  $pairs
     * @param  array<string, string>  $texts
     * @param  list<array<string, mixed>>  $known
     * @param  callable(StudioArabicLookupPrompt): array<string, mixed>  $ask
     * @return array{equivalents: list<array{of: string, language: string, phrase: string, role: string, looked_up: true}>, trace: ?array<string, mixed>}
     */
    public function lookUp(int $workspaceId, array $pairs, array $texts, array $known, callable $ask): array
    {
        $none = ['equivalents' => [], 'trace' => null];
        $arabic = array_filter($texts, static fn ($text) => is_string($text) && $text !== '' && StudioArabic::has($text));
        if ($arabic === []) {
            return $none;
        }

        $have = [];
        foreach ($known as $equivalent) {
            if (($equivalent['language'] ?? null) === 'ar' && ($equivalent['role'] ?? 'find') === 'find') {
                $have[self::key((string) ($equivalent['of'] ?? ''))] = true;
            }
        }
        $names = [];
        // The forms with Arabic that print each Hebrew name: the only ones its Arabic is read off and checked in.
        $printing = [];
        foreach ($pairs as $pair) {
            $key = self::key($pair['find']);
            if (isset($have[$key]) || isset($names[$key]) || count($names) >= StudioArabicLookupPrompt::MAX_NAMES) {
                continue;
            }
            $printing[$key] = $this->printing($pair['find'], $pair['morphology'], $arabic);
            $passages = $printing[$key] === [] ? [] : $this->passages($pair['find'], $pair['morphology'], $printing[$key]);
            if ($passages !== []) {
                $names[$key] = ['id' => 'n' . (count($names) + 1)] + $pair + ['passages' => $passages];
            }
        }
        if ($names === []) {
            return $none;
        }

        $prompt = new StudioArabicLookupPrompt(array_values($names));
        $trace = ['model' => $prompt->model(), 'system_prompt' => $prompt->systemMessage(), 'user_prompt' => $prompt->renderedPrompt(), 'asked' => array_values(array_column($names, 'find'))];
        try {
            $raw = $ask($prompt);
        } catch (Throwable $exception) {
            Log::info('Studio Arabic lookup failed', ['workspace_id' => $workspaceId, 'error' => $exception->getMessage()]);

            return ['equivalents' => [], 'trace' => $trace + ['error' => Str::limit($exception->getMessage(), 500)]];
        }

        $byId = array_column(array_values($names), null, 'id');
        $claims = $this->claims($workspaceId, $known);
        // Each form's Arabic folded once, the library's reused. Counted over every form of the workspace
        // with Arabic and Hebrew text, its scope's included: a change asked of the forms that print a name
        // leaves none in scope that print its Arabic without it.
        $library = $this->library($workspaceId);
        $folded = array_map(static fn (array $form) => $form['folded'], $library);
        foreach ($printing as $forms) {
            foreach ($forms as $id => $text) {
                $folded[$id] ??= self::fold($text);
            }
        }
        foreach ($arabic as $id => $text) {
            if (! isset($library[$id]) && self::saysHebrew($text)) {
                $library[$id] = ['text' => $text, 'folded' => $folded[$id] ??= self::fold($text)];
            }
        }
        $candidates = [];
        foreach ((array) ($raw['names'] ?? []) as $answer) {
            $name = is_array($answer) ? ($byId[(string) ($answer['id'] ?? '')] ?? null) : null;
            // In standard letters, as a person types it: the forms a PDF's text gives the model may be presentation forms.
            $find = is_string($answer['find_ar'] ?? null) ? StudioTextAnalyzer::canonical(StudioArabic::standard($answer['find_ar'])) : '';
            if ($name === null) {
                continue;
            }
            $key = self::key($name['find']);
            // Only an Arabic name a form prints beside the Hebrew name, as the engine will find it.
            $regex = $find !== '' && StudioArabic::isArabic($find) && mb_strlen($find) <= 200 ? self::arabicRegex($find) : null;
            $forms = $regex === null ? [] : array_map('strval', array_keys(array_filter($printing[$key] ?? [], static fn (string $text, string|int $id) => preg_match($regex, $folded[$id]) === 1, ARRAY_FILTER_USE_BOTH)));
            $new = is_string($answer['new_text_ar'] ?? null) ? StudioTextAnalyzer::canonical(StudioArabic::standard($answer['new_text_ar'])) : '';
            $counts = $regex === null ? null : $this->counted($name['find'], $name['morphology'], $regex, $library);
            $candidates[] = [
                'name' => $name,
                'find' => $find,
                'new' => $new,
                'forms' => $forms,
                'counts' => $counts,
                // Never another name's Arabic: the workspace's own, or printed apart from the Hebrew name, or it without it.
                'refused' => $forms === [] ? null : ($this->claimedBy($name['find'], $find, $claims) ?? self::apart($counts)),
                // Never another name's Arabic for the new name either.
                'new_refused' => $new === '' || $name['replace'] === '' ? null : $this->claimedBy($name['replace'], $new, $claims),
            ];
        }
        // Two names asked together that got the same Arabic: neither can be told it is theirs. Two
        // spellings of one name («מינהל», «מנהל») are one name.
        $standing = array_filter($candidates, static fn (array $candidate) => $candidate['forms'] !== [] && $candidate['refused'] === null);
        foreach ($standing as $index => $candidate) {
            foreach ($standing as $other => $another) {
                if ($other !== $index && self::bare($another['name']['find']) !== self::bare($candidate['name']['find']) && self::sameArabic($candidate['find'], $another['find'])) {
                    $candidates[$index]['refused'] = ['reason' => 'shared', 'name' => $another['name']['find']];
                }
            }
        }

        $equivalents = [];
        $dropped = [];
        $answers = [];
        foreach ($candidates as $candidate) {
            ['name' => $name, 'find' => $find, 'new' => $new, 'forms' => $forms, 'refused' => $refused] = $candidate;
            $kept = $forms !== [] && $refused === null;
            // What was asked and answered for each name, the forms that print what was kept, and how the
            // workspace's forms print the two names together and apart, for whoever checks it.
            // Why one printed beside the name was refused, when it was.
            $answers[] = ['name' => $name['find'], 'find_ar' => $find === '' ? null : $find, 'new_text_ar' => $new === '' ? null : $new,
                'kept' => $kept, 'forms' => count($forms), 'document_ids' => array_slice($forms, 0, 20)]
                + ($candidate['counts'] === null ? [] : ['library' => $candidate['counts']])
                + ($refused === null ? [] : ['refused' => $refused])
                + ($candidate['new_refused'] === null ? [] : ['new_text_refused' => $candidate['new_refused']]);
            if (! $kept) {
                if ($find !== '') {
                    $dropped[] = $find;
                }

                continue;
            }
            $equivalents[] = ['of' => StudioTextAnalyzer::canonical($name['find']), 'language' => 'ar', 'phrase' => $find, 'role' => 'find', 'looked_up' => true];
            if ($new !== '' && $name['replace'] !== '' && $candidate['new_refused'] === null && StudioArabic::isArabic($new) && mb_strlen($new) <= 200) {
                $equivalents[] = ['of' => StudioTextAnalyzer::canonical($name['replace']), 'language' => 'ar', 'phrase' => $new, 'role' => 'new_text', 'looked_up' => true];
            }
        }
        return ['equivalents' => $equivalents, 'trace' => $trace + [
            'raw_response' => json_encode($raw, JSON_UNESCAPED_UNICODE),
            'kept' => array_values(array_map(static fn (array $equivalent) => $equivalent['role'] . ': ' . $equivalent['of'] . ' → ' . $equivalent['phrase'], $equivalents)),
            'dropped' => $dropped,
            'answers' => $answers,
        ]];
    }

    /**
     * The Arabic the workspace already gives other names: its profile's
     * pairs, and the request's own equivalents.
     *
     * @param  list<array<string, mixed>>  $known
     * @return list<array{he: string, ar: string}>
     */
    private function claims(int $workspaceId, array $known): array
    {
        $claims = [];
        foreach (app(StudioProfile::class)->equivalents($workspaceId) as $pair) {
            $claims[] = ['he' => StudioTextAnalyzer::canonical((string) $pair['he']), 'ar' => StudioTextAnalyzer::canonical((string) $pair['ar'])];
        }
        // A new name's proposed Arabic claims nothing: it is what the change writes, not what the forms say.
        foreach ($known as $equivalent) {
            if (($equivalent['language'] ?? null) === 'ar' && ($equivalent['role'] ?? 'find') === 'find' && is_string($equivalent['of'] ?? null) && is_string($equivalent['phrase'] ?? null)) {
                $claims[] = ['he' => StudioTextAnalyzer::canonical($equivalent['of']), 'ar' => StudioTextAnalyzer::canonical($equivalent['phrase'])];
            }
        }

        return array_values(array_filter($claims, static fn (array $claim) => $claim['he'] !== '' && $claim['ar'] !== '' && StudioArabic::isArabic($claim['ar'])));
    }

    /**
     * The name whose Arabic, as the workspace's profile gives it, an Arabic
     * name proposed for another Hebrew name holds ({@see claimedBy()}): on
     * the chat path, a model's or one remembered, before it is a change's
     * Arabic row or remembered (the API review, October 24). Null when it
     * is no other name's.
     *
     * @return array{reason: string, name: string}|null
     */
    public function claimedInProfile(int $workspaceId, string $hebrew, string $arabic): ?array
    {
        return $this->claimedBy(StudioTextAnalyzer::canonical($hebrew), StudioTextAnalyzer::canonical($arabic), $this->claims($workspaceId, []));
    }

    /**
     * How the workspace's bilingual forms print each Hebrew name and an
     * Arabic one proposed for it ({@see counted()}): on the chat path, for
     * the Arabic a selection prints but never beside its name
     * ({@see neverBeside()}), and for `studio:vet-equivalents --try`.
     *
     * @param  array<string, array{hebrew: string, morphology: string, arabic: string}>  $pairs
     * @return array<string, array{together: int, apart: int, alone: int}>
     */
    public function bilingualCounts(int $workspaceId, array $pairs): array
    {
        if ($pairs === []) {
            return [];
        }
        $library = $this->bilingual($workspaceId);

        return array_map(fn (array $pair) => $this->counted($pair['hebrew'], $pair['morphology'], self::arabicRegex($pair['arabic']), $library), $pairs);
    }

    /**
     * Whether an Arabic name proposed for a Hebrew one, as the workspace's
     * bilingual forms print the two, is refused as never beside it
     * (`not_beside`): none of them prints the two together, while more of
     * them than a slip of the text explains ({@see ELSEWHERE}) print it
     * without the name, or the name without it - printed only beside other
     * names, it may be any of theirs. Where none prints either (a library
     * whose Hebrew and Arabic forms are separate), nothing tells.
     *
     * @param  array{together: int, apart: int, alone: int}  $counts
     */
    public static function neverBeside(array $counts): bool
    {
        return $counts['together'] === 0 && max($counts['apart'], $counts['alone']) > self::ELSEWHERE;
    }

    /**
     * Another name's Arabic in an answer: one the workspace gives another
     * Hebrew name, held whole in the answer («מינהל הגמלאות» →
     * «مؤسسة التأمين الوطني»). Its own only when the Hebrew name holds that
     * name and the answer says more than its Arabic: «המוסד לביטוח לאומי»
     * holds «הביטוח הלאומי», and «مؤسسة التأمين الوطني» is more than
     * «التأمين الوطني» - never «التأمين الوطني» itself. The longest such.
     * A name is never another to itself, its letters in front and its
     * spelling aside: «ביטוח לאומי» and «הבטוח הלאומי» are «הביטוח הלאומי»,
     * and «التأمين الوطني» is their own.
     *
     * @param  list<array{he: string, ar: string}>  $claims
     * @return array{reason: string, name: string}|null
     */
    private function claimedBy(string $hebrew, string $arabic, array $claims): ?array
    {
        $found = null;
        foreach ($claims as $claim) {
            if (self::key($claim['he']) === self::key($hebrew) || ($this->holds($hebrew, $claim['he']) && $this->holds($claim['he'], $hebrew))
                || preg_match(self::arabicRegex($claim['ar']), self::fold($arabic)) !== 1
                || ($this->holds($hebrew, $claim['he']) && self::beyond($arabic, $claim['ar']))
                || ($found !== null && mb_strlen($claim['ar']) <= mb_strlen($found['ar']))) {
                continue;
            }
            $found = $claim;
        }

        return $found === null ? null : ['reason' => 'claimed', 'name' => $found['he']];
    }

    /**
     * Whether an Arabic name says more than another's Arabic it holds: a
     * word of three letters or more left once every place it holds it is
     * taken out («مؤسسة» of «مؤسسة التأمين الوطني», never «في»).
     */
    private static function beyond(string $arabic, string $held): bool
    {
        $left = (string) preg_replace(self::arabicRegex($held), ' ', self::fold($arabic));

        return preg_match('/\p{Arabic}{3,}/u', $left) === 1;
    }

    /**
     * How a library's forms ({@see library()}, {@see bilingual()}) print a
     * Hebrew name and an Arabic one: together; the Arabic without the
     * Hebrew name; and the Hebrew name without the Arabic.
     *
     * @param  array<string, array{text: string, folded: string}>  $library
     * @return array{together: int, apart: int, alone: int}
     */
    private function counted(string $hebrew, string $morphology, string $arabicRegex, array $library): array
    {
        try {
            $hebrewRegex = $this->analyzer->phraseRegex($hebrew, in_array($morphology, ['none', 'he_prefixes', 'he_definite_np'], true) ? $morphology : 'he_prefixes');
        } catch (Throwable) {
            return ['together' => 0, 'apart' => 0, 'alone' => 0];
        }
        $counts = ['together' => 0, 'apart' => 0, 'alone' => 0];
        foreach ($library as $form) {
            $says = preg_match($hebrewRegex, $form['text']) === 1;
            $prints = preg_match($arabicRegex, $form['folded']) === 1;
            match (true) {
                $says && $prints => $counts['together']++,
                $prints => $counts['apart']++,
                $says => $counts['alone']++,
                default => null,
            };
        }

        return $counts;
    }

    /**
     * An Arabic printed apart from its Hebrew name, or the name apart from
     * it, in more forms than a slip of the text explains ({@see ELSEWHERE}):
     * the Arabic of a name the Hebrew one only stands beside («מינהל הגמלאות»
     * under «המוסד לביטוח לאומי»: `printed_apart`, beyond a tenth of the
     * forms that print both), or of a name that only stands beside it (the
     * institute answered with «إدارة المخصصات»: `printed_alone`, beyond a
     * quarter - a name printed in every form is printed in some without its
     * Arabic, whose part of the form is less).
     *
     * @param  array{together: int, apart: int, alone: int}|null  $counts
     * @return array{reason: string, forms: int}|null
     */
    private static function apart(?array $counts): ?array
    {
        if ($counts === null) {
            return null;
        }

        return match (true) {
            $counts['apart'] > max(self::ELSEWHERE, intdiv($counts['together'], self::APART_SHARE)) => ['reason' => 'printed_apart', 'forms' => $counts['apart']],
            $counts['alone'] > max(self::ELSEWHERE, intdiv($counts['together'], self::ALONE_SHARE)) => ['reason' => 'printed_alone', 'forms' => $counts['alone']],
            default => null,
        };
    }

    /**
     * The workspace's forms the lookup's guards read: each with Arabic and
     * Hebrew text ({@see saysHebrew()}) - a bilingual form, and a Hebrew one
     * whose only Arabic is its letterhead, as many of BTL's are - their
     * current text as the guards read it: read once a lookup, never kept
     * past it.
     *
     * @return array<string, array{text: string, folded: string}>
     */
    private function library(int $workspaceId): array
    {
        return $this->forms($workspaceId, null, self::saysHebrew(...));
    }

    /**
     * The workspace's bilingual forms - each language at least a tenth of
     * its letters ({@see StudioTextAnalyzer::language()}: `mixed`) - for the
     * chat path's vetting: a Hebrew form under an Arabic letterhead says
     * nothing there, where the forms alone decide a live change's row.
     *
     * @return array<string, array{text: string, folded: string}>
     */
    private function bilingual(int $workspaceId): array
    {
        return $this->forms($workspaceId, 'mixed', fn (string $text) => $this->analyzer->language($text) === 'mixed');
    }

    /**
     * A workspace's forms as each guard reads them: in one language as the
     * database stores it (the chat path's bilingual forms, `mixed`: Arabic
     * already), or else those whose current text has Arabic, as the database
     * finds it - never every excerpt of the library read for a lookup.
     *
     * @param  callable(string): bool  $reads
     * @return array<string, array{text: string, folded: string}>
     */
    private function forms(int $workspaceId, ?string $language, callable $reads): array
    {
        $forms = [];
        StudioDocument::query()->where('workspace_id', $workspaceId)->whereNotNull('current_version_id')
            ->when($language !== null, static fn ($query) => $query->where('language', $language))
            ->when($language === null, static fn ($query) => $query->whereHas('currentVersion', static function ($version) {
                // StudioArabic's script, as each database matches a character class.
                $class = "[\u{0600}-\u{06FF}\u{FB50}-\u{FDFF}\u{FE70}-\u{FEFC}]";
                match ($version->getConnection()->getDriverName()) {
                    'pgsql' => $version->whereRaw('text_excerpt ~ ?', [$class]),
                    'sqlite' => $version->whereRaw('text_excerpt GLOB ?', ['*' . $class . '*']),
                    default => null,
                };
            }))
            ->with('currentVersion:id,text_excerpt')
            ->select(['id', 'current_version_id'])
            ->chunkById(200, static function ($documents) use (&$forms, $reads) {
                foreach ($documents as $document) {
                    $text = (string) ($document->currentVersion?->text_excerpt ?? '');
                    if ($reads($text)) {
                        $forms[(string) $document->id] = ['text' => $text, 'folded' => self::fold($text)];
                    }
                }
            });

        return $forms;
    }

    /** Whether a form has Arabic and Hebrew text ({@see HEBREW_TEXT}), as the lookup's guards read it. */
    private static function saysHebrew(string $text): bool
    {
        return $text !== '' && StudioArabic::has($text) && preg_match_all('/[\x{05D0}-\x{05EA}]/u', $text) >= self::HEBREW_TEXT;
    }

    /**
     * A text's Arabic as the guards compare it: as the engine folds it, its
     * ة as ه - a name written either way is one name to them.
     */
    private static function fold(string $text): string
    {
        return strtr(StudioArabic::fold($text), ['ة' => 'ه']);
    }

    /** An Arabic name as the guards look for it, over {@see fold()}ed text. */
    private static function arabicRegex(string $phrase): string
    {
        return StudioArabic::phraseRegex(strtr(StudioArabic::fold($phrase), ['ة' => 'ه']));
    }

    /**
     * Whether a Hebrew name holds another, word by word, each word with or
     * without the letters it carries and its article: «המוסד לביטוח לאומי»
     * holds «הביטוח הלאומי» («לביטוח» is «ביטוח», «לאומי» is «הלאומי» less its
     * article), «מינהל הגמלאות» holds no part of it.
     */
    private function holds(string $hebrew, string $other): bool
    {
        $words = static fn (string $name): array => array_map(self::wordForms(...), preg_split('/[^\p{Hebrew}\p{N}"\'׳״]+/u', StudioTextAnalyzer::canonical($name), -1, PREG_SPLIT_NO_EMPTY) ?: []);
        [$in, $sought] = [$words($hebrew), $words($other)];
        if ($sought === [] || count($sought) > count($in)) {
            return false;
        }
        for ($start = 0; $start + count($sought) <= count($in); $start++) {
            foreach ($sought as $offset => $forms) {
                if (array_intersect($forms, $in[$start + $offset]) === []) {
                    continue 2;
                }
            }

            return true;
        }

        return false;
    }

    /**
     * A Hebrew word as it is, and as it is without each run of the letters
     * a word carries in front - ו, ש or כש, a preposition, the article - when
     * at least two letters are left: «לביטוח» is «ביטוח», «הלאומי» is «לאומי».
     * Each with its yod inside a word taken out ({@see bare()}): two
     * spellings of one word are one, «הבטוח» is «הביטוח».
     *
     * @return list<string>
     */
    private static function wordForms(string $word): array
    {
        $forms = [$word];
        for ($cut = 1; $cut <= min(4, mb_strlen($word) - 2); $cut++) {
            if (preg_match('/^ו?(?:כש|ש)?[מלבכ]?ה?$/u', mb_substr($word, 0, $cut)) === 1) {
                $forms[] = mb_substr($word, $cut);
            }
        }

        return array_values(array_unique(array_map(self::unvowelled(...), $forms)));
    }

    /** Whether two Arabic names are one, as the engine would find either. */
    private static function sameArabic(string $one, string $other): bool
    {
        return preg_match(self::arabicRegex($other), self::fold($one)) === 1 && preg_match(self::arabicRegex($one), self::fold($other)) === 1;
    }

    /**
     * A Hebrew name with the yod inside its words taken out, so two
     * spellings of one name are one: «מינהל» and «מנהל», «ביטוח» and «בטוח».
     * Never its vav: «מוסד» is not «מסד», nor «רשות» «רשת».
     */
    private static function bare(string $hebrew): string
    {
        return self::unvowelled(self::key($hebrew));
    }

    /** Hebrew text with the yod inside its words taken out ({@see bare()}). */
    private static function unvowelled(string $hebrew): string
    {
        return (string) preg_replace('/(?<=\p{Hebrew})י(?=\p{Hebrew})/u', '', $hebrew);
    }

    /** Whether the lookup is switched on (a setting; absent, off). */
    public static function switchedOn(): bool
    {
        try {
            return (Setting::get(SettingsKey::STUDIO_ARABIC_LOOKUP)['on'] ?? false) === true;
        } catch (Throwable) {
            return false;
        }
    }

    /** Switches it on or off, saying who and when. */
    public static function switchTo(bool $on, ?string $by = null): void
    {
        Setting::set(SettingsKey::STUDIO_ARABIC_LOOKUP, ['on' => $on, 'by' => $by, 'at' => now()->toIso8601String()]);
    }

    /** @return array{on: bool, by: ?string, at: ?string} */
    public static function state(): array
    {
        $state = (array) (Setting::get(SettingsKey::STUDIO_ARABIC_LOOKUP) ?? []);

        return ['on' => ($state['on'] ?? false) === true, 'by' => $state['by'] ?? null, 'at' => $state['at'] ?? null];
    }

    /**
     * Each Hebrew change's name and its new text: a rename's, and each pair
     * of a replacement. Never what takes something out - a deletion, or an
     * item taken out of a list ("בדואר, בפקס או" → "בדואר או"): a change that
     * removes is in Hebrew only, and the plan's Arabic row says what its
     * Arabic still says (`arabic_left`), never changing it.
     *
     * @param  array<string, mixed>  $plan
     * @return list<array{find: string, replace: string, morphology: string}>
     */
    public static function pairs(array $plan): array
    {
        $out = [];
        foreach ((array) ($plan['rules'] ?? []) as $rule) {
            if (! is_array($rule) || ($rule['language'] ?? 'he') !== 'he') {
                continue;
            }
            $pairs = match ($rule['type'] ?? null) {
                'rename_entity' => [['find' => $rule['find'] ?? '', 'replace' => $rule['replace'] ?? '']],
                'replace_text' => array_values(array_filter((array) ($rule['pairs'] ?? []), static fn ($pair) => is_array($pair)
                    && ! self::takesOut((string) ($pair['find'] ?? ''), (string) ($pair['replace'] ?? '')))),
                default => [],
            };
            foreach ($pairs as $pair) {
                $find = trim((string) ($pair['find'] ?? ''));
                if ($find !== '' && preg_match('/\p{Hebrew}/u', $find) === 1) {
                    $out[] = ['find' => $find, 'replace' => trim((string) ($pair['replace'] ?? '')), 'morphology' => (string) ($rule['morphology'] ?? 'he_prefixes')];
                }
            }
        }

        return $out;
    }

    /**
     * Whether a replacement only takes words out of what it finds, in their
     * order: nothing left, or fewer of the same words ("בדואר, בפקס או" →
     * "בדואר או"). A rename's new words are never that.
     */
    private static function takesOut(string $find, string $replace): bool
    {
        $words = static fn (string $text): array => preg_split('/\s+/u', trim((string) preg_replace('/[^\p{L}\p{N}\s"\'׳״\-]+/u', ' ', $text)), -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $from = $words($find);
        $to = $words($replace);
        if ($to === []) {
            return true;
        }
        if (count($to) >= count($from)) {
            return false;
        }
        $at = 0;
        foreach ($from as $word) {
            if ($at < count($to) && $word === $to[$at]) {
                $at++;
            }
        }

        return $at === count($to);
    }

    /**
     * The Arabic a name is likely said in: of the forms that print the
     * Hebrew name, their Arabic - the lines near the name first, then the
     * rest in order - up to a budget per form; where no form prints both,
     * the Arabic of the Arabic forms.
     *
     * @param  array<string, string>  $arabic
     * @return list<string>
     */
    private function passages(string $find, string $morphology, array $arabic): array
    {
        try {
            $regex = $this->analyzer->phraseRegex($find, in_array($morphology, ['none', 'he_prefixes', 'he_definite_np'], true) ? $morphology : 'he_prefixes');
        } catch (Throwable) {
            return [];
        }

        $bilingual = [];
        foreach ($arabic as $text) {
            if (preg_match($regex, $text) === 1) {
                $bilingual[] = $text;
                if (count($bilingual) >= self::FORMS) {
                    break;
                }
            }
        }

        $passages = [];
        foreach ($bilingual !== [] ? $bilingual : array_slice(array_values($arabic), 0, self::FORMS) as $text) {
            $lines = preg_split('/\R/u', $text) ?: [];
            $near = [];
            foreach ($lines as $index => $line) {
                if (preg_match($regex, $line) === 1) {
                    foreach (range(max(0, $index - self::NEAR), min(count($lines) - 1, $index + self::NEAR)) as $at) {
                        $near[$at] = true;
                    }
                }
            }
            ksort($near);
            $order = [...array_keys($near), ...array_diff(array_keys($lines), array_keys($near))];
            $chars = 0;
            foreach ($order as $index) {
                $said = Str::limit(self::arabicOf($lines[$index]), self::PASSAGE_CHARS, '…');
                if ($said === '' || in_array($said, $passages, true)) {
                    continue;
                }
                if ($chars + mb_strlen($said) > self::FORM_CHARS) {
                    break;
                }
                $passages[] = $said;
                $chars += mb_strlen($said);
            }
        }

        return $passages;
    }

    /**
     * The forms with Arabic that print a Hebrew name, as the change matches it.
     *
     * @param  array<string, string>  $arabic
     * @return array<string, string>
     */
    private function printing(string $find, string $morphology, array $arabic): array
    {
        try {
            $regex = $this->analyzer->phraseRegex($find, in_array($morphology, ['none', 'he_prefixes', 'he_definite_np'], true) ? $morphology : 'he_prefixes');
        } catch (Throwable) {
            return [];
        }

        return array_filter($arabic, static fn (string $text) => preg_match($regex, $text) === 1);
    }

    /** A line's Arabic: its runs of Arabic, with what stands between their words. */
    private static function arabicOf(string $line): string
    {
        preg_match_all('/[\x{0600}-\x{06FF}\x{FB50}-\x{FDFF}\x{FE70}-\x{FEFC}](?:[\x{0600}-\x{06FF}\x{FB50}-\x{FDFF}\x{FE70}-\x{FEFC}\s\d\p{P}]*[\x{0600}-\x{06FF}\x{FB50}-\x{FDFF}\x{FE70}-\x{FEFC}])?/u', $line, $runs);

        return trim(implode(' … ', $runs[0]));
    }

    private static function key(string $phrase): string
    {
        return mb_strtolower(StudioTextAnalyzer::canonical($phrase));
    }
}
