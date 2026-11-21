<?php

namespace App\Service\Studio;

/**
 * A query read back in Hebrew, from the query itself: the answer's headline
 * ("154 טפסים מזכירים «פקס» ואינם מזכירים «וואטסאפ»") and the reading shown
 * before it ("טפסים שמזכירים «פקס»…"). Every number is one the code counted.
 */
class StudioQuerySentence
{
    /**
     * @param  array<string, mixed>  $dsl  a normalised DSL
     * @param  array{variants: list<array<string, mixed>>, docs_with_2plus: array{count: int}}|null  $variants
     * @param  int|null  $copies  for a query about one form number: how many forms in scope carry it
     */
    public static function answer(array $dsl, int $count, int $total, ?array $variants = null, ?int $copies = null): string
    {
        if ($variants !== null) {
            $parts = array_map(static fn (array $row) => self::t('variant', ['phrase' => $row['phrase'], 'documents' => $row['documents']]), $variants['variants']);

            return implode(', ', $parts) . '. ' . trans_choice('studio.query.mixed', $variants['docs_with_2plus']['count'], ['count' => $variants['docs_with_2plus']['count']], 'he');
        }

        // The whole library, asked as every format: "בספרייה יש 564 טפסים."
        if (self::wholeLibrary($dsl)) {
            return trans_choice('studio.query.library', $total, ['count' => $total], 'he');
        }

        if ($copies !== null && ($sentence = self::aboutForm($dsl, $count, $copies)) !== null) {
            return $sentence;
        }

        [$verbs, $filters] = self::fragments($dsl, $count === 1);

        if ($count === 0) {
            return self::t('none', ['reading' => self::reading($verbs, $filters, plural: true, relative: true)]);
        }

        $subject = $count === 1 ? self::t('one') : self::t('many', ['count' => $count, 'total' => $total]);

        return trim($subject . ' ' . self::reading($verbs, $filters, plural: $count !== 1, relative: false)) . '.';
    }

    /**
     * A question about one form by its number, said about that form: "אין
     * בספרייה טופס 99999.", "טופס 972 מזכיר «חתימה».", "טופס 972 אינו מזכיר
     * «לצרף»." — not "טופס אחד בטופס 972". Null when the query asks more
     * than a form and its words, and the general sentence says it.
     */
    private static function aboutForm(array $dsl, int $count, int $copies): ?string
    {
        $codes = $dsl['filters']['form_codes'] ?? [];
        $others = array_filter(array_diff_key((array) ($dsl['filters'] ?? []), ['form_codes' => true, 'doc_type' => true]), static fn ($value) => $value !== null && $value !== []);
        $types = (array) ($dsl['filters']['doc_type'] ?? []);
        $anyFormat = $types === [] || array_diff(\App\Models\Studio\StudioDocument::FORMATS, $types) === [];
        if (count($codes) !== 1 || $others !== [] || ! $anyFormat || ($dsl['variants_of'] ?? null) !== null) {
            return null;
        }
        $code = $codes[0];
        if ($copies === 0) {
            return self::t('no_such_form', ['code' => $code]);
        }

        $words = ($dsl['all'] ?? []) !== [] || ($dsl['any'] ?? []) !== [];
        if (! $words) {
            return $copies === 1 ? self::t('form_in_library', ['code' => $code]) : self::t('form_copies', ['code' => $code, 'count' => $copies]);
        }
        if ($copies > 1) {
            return null;
        }

        if ($count === 1) {
            [$verbs] = self::fragments($dsl, true);

            return self::t('form_does', ['code' => $code, 'reading' => self::reading($verbs, [], plural: false, relative: false)]);
        }

        // Not found in it: said plainly when the query only asked for words.
        $positive = array_values(array_filter($dsl['all'] ?? [], static fn (array $item) => ! isset($item['not'])));
        if (count($positive) !== count($dsl['all'] ?? [])) {
            return null;
        }
        $phrases = [...array_column($positive, 'phrase'), ...array_column($dsl['any'] ?? [], 'phrase')];
        if (count($phrases) === 1) {
            return self::t('form_lacks', ['code' => $code, 'phrase' => StudioHebrew::quote($phrases[0])]);
        }

        return ($dsl['all'] ?? []) === [] ? self::t('form_lacks_any', ['code' => $code, 'phrases' => self::quoted($phrases, self::t('or'))]) : null;
    }

    /** The reading of a query without its count: 'טפסים שמזכירים "פקס" …'. */
    public static function interpretation(array $dsl): string
    {
        if (isset($dsl['sort'])) {
            return self::t('sorted_' . $dsl['sort']['order']) . self::among($dsl);
        }
        if (isset($dsl['group_by'])) {
            return self::t('per_folder') . self::among($dsl);
        }

        if (self::wholeLibrary($dsl)) {
            return self::t('all_forms');
        }

        if (($dsl['variants_of'] ?? null) !== null) {
            return self::t('wordings', ['phrases' => self::quoted($dsl['variants_of'], self::t('or'))]);
        }

        [$verbs, $filters] = self::fragments($dsl, false);

        return trim(self::t('forms') . ' ' . self::reading($verbs, $filters, plural: true, relative: true));
    }

    /**
     * Where a query looks, to follow a verb: "בטופס 972", "בתיקייה «אבטלה»",
     * "בטפסים שמזכירים «פקס»". Null when it looks at the whole library.
     */
    public static function where(array $dsl): ?string
    {
        $dsl = array_diff_key($dsl, ['sort' => true, 'group_by' => true]);
        if (self::wholeLibrary($dsl) || ($dsl['variants_of'] ?? null) !== null) {
            return null;
        }

        [$verbs, $filters] = self::fragments($dsl, false);
        if ($verbs === []) {
            return $filters === [] ? null : implode(', ', $filters);
        }

        return 'ב' . self::interpretation($dsl);
    }

    /**
     * The forms a sorted question names, by the version date printed on
     * them: "הטופס הישן ביותר לפי תאריך הגרסה המודפס בו הוא טופס 360 (01.1995)."
     *
     * @param  list<array{id: string, title: string, form_code: ?string, version_label: string}>  $rows  the forms named, in order
     * @param  int  $tied  how many forms share the first one's date
     * @param  int  $undated  forms in scope that print no date
     */
    public static function byVersion(array $dsl, array $rows, int $tied, int $undated): string
    {
        $order = $dsl['sort']['order'];
        if ($rows === []) {
            return self::t('no_version_dates') . self::among($dsl) . '.';
        }

        $name = static fn (array $row) => self::formName($row);
        $dated = static fn (array $row) => self::t('dated', ['form' => self::formName($row), 'label' => $row['version_label']]);
        $labels = array_values(array_unique(array_column($rows, 'version_label')));
        $text = match (true) {
            // "מתי עודכן טופס 972?": the date it prints, and any other its copies print.
            self::oneForm($dsl) => self::t('form_date', ['code' => $dsl['filters']['form_codes'][0], 'label' => $labels[0]])
                . (count($labels) > 1 ? ' ' . trans_choice('studio.query.form_other_dates', count($labels) - 1, ['labels' => self::listed(array_slice($labels, 1), count($labels) - 1)], 'he') : ''),
            count($rows) === 1 => self::t($order . '_one', ['form' => $dated($rows[0])]) . self::among($dsl),
            $dsl['sort']['limit'] === 1 => self::t($order . '_tied', [
                'label' => $rows[0]['version_label'],
                'count' => $tied,
                'forms' => self::listed(array_map($name, $rows), $tied),
            ]) . self::among($dsl),
            default => self::t($order . '_many', ['count' => count($rows), 'forms' => self::listed(array_map($dated, $rows), count($rows))]) . self::among($dsl),
        };
        $text .= '.';

        return $undated === 0 ? $text : $text . ' ' . trans_choice('studio.query.undated', $undated, ['count' => $undated], 'he');
    }

    /** A query for one form number and no words, filter or format: "מה זה טופס 972?". */
    public static function onlyForm(array $dsl): bool
    {
        $filters = (array) ($dsl['filters'] ?? []);
        $types = (array) ($filters['doc_type'] ?? []);
        $others = array_filter(array_diff_key($filters, ['form_codes' => true, 'doc_type' => true]), static fn ($value) => $value !== null && $value !== []);

        return count($filters['form_codes'] ?? []) === 1 && $others === [] && ($dsl['all'] ?? []) === [] && ($dsl['any'] ?? []) === []
            && ($dsl['variants_of'] ?? null) === null && ($types === [] || array_diff(\App\Models\Studio\StudioDocument::FORMATS, $types) === []);
    }

    /** A query for one form by its number and nothing else: "טופס 972". */
    public static function oneForm(array $dsl): bool
    {
        return count($dsl['filters']['form_codes'] ?? []) === 1 && ($dsl['all'] ?? []) === [] && ($dsl['any'] ?? []) === [];
    }

    /**
     * Forms counted per folder, most first: "564 טפסים ב־33 תיקיות: כללי 115 · נכות כללית 40 · …".
     *
     * @param  list<array{label_he: string, count: int}>  $groups
     */
    public static function byFolder(array $dsl, array $groups, int $count, int $total): string
    {
        if ($groups === []) {
            return self::answer(array_diff_key($dsl, ['group_by' => true]), 0, $total);
        }

        return trans_choice('studio.query.by_folder', count($groups), [
            'forms' => trans_choice('studio.query.forms_count', $count, ['count' => $count], 'he'),
            'folders' => count($groups),
            'list' => implode(' · ', array_map(static fn (array $group) => $group['label_he'] . ' ' . $group['count'], $groups)),
        ], 'he') . self::among($dsl) . '.';
    }

    /** The name a form goes by in an answer: its number, or its title. */
    private static function formName(array $row): string
    {
        return ($row['form_code'] ?? '') !== '' ? self::t('form_number', ['code' => $row['form_code']]) : StudioHebrew::quote((string) $row['title']);
    }

    /** "a, b ו־c", and how many more when there are more than shown. */
    private static function listed(array $items, int $total): string
    {
        $shown = array_slice($items, 0, 10);
        $last = array_pop($shown);
        $text = $shown === [] ? (string) $last : implode(', ', $shown) . ' ו' . $last;

        return $total > count($items) ? $text . ' ' . self::t('and_more', ['count' => $total - count($items)]) : $text;
    }

    /**
     * What a sorted or grouped answer is limited to, in brackets after it:
     * " (בתיקייה «אבטלה»)", " (מבין הטפסים שמזכירים «פקס»)"; nothing for the library.
     */
    private static function among(array $dsl): string
    {
        $plain = array_diff_key($dsl, ['sort' => true, 'group_by' => true]);
        if (self::wholeLibrary($plain)) {
            return '';
        }

        [$verbs, $filters] = self::fragments($plain, false);
        if ($verbs === []) {
            return $filters === [] ? '' : ' (' . implode(', ', $filters) . ')';
        }

        return ' (' . self::t('among', ['forms' => self::interpretation($plain)]) . ')';
    }

    /** A query of no condition but every format: the library itself. */
    private static function wholeLibrary(array $dsl): bool
    {
        $filters = (array) ($dsl['filters'] ?? []);
        $types = (array) ($filters['doc_type'] ?? []);
        sort($types);
        $formats = \App\Models\Studio\StudioDocument::FORMATS;
        sort($formats);

        return ($dsl['all'] ?? []) === [] && ($dsl['any'] ?? []) === [] && ($dsl['variants_of'] ?? null) === null
            && $types === $formats
            && array_filter(array_diff_key($filters, ['doc_type' => true]), static fn ($value) => $value !== null && $value !== []) === [];
    }

    /**
     * @return array{0: list<string>, 1: list<string>}
     */
    private static function fragments(array $dsl, bool $singular): array
    {
        $mention = $singular ? self::t('mentions') : self::t('mention');
        $notMention = $singular ? self::t('not_mentions') : self::t('not_mention');
        $verbs = [];

        $positive = array_values(array_filter($dsl['all'] ?? [], static fn (array $item) => ! isset($item['not'])));
        $negative = array_column(array_filter($dsl['all'] ?? [], static fn (array $item) => isset($item['not'])), 'not');
        $any = $dsl['any'] ?? [];

        if ($positive !== []) {
            $verbs[] = $mention . ' ' . self::said($positive, self::t('and'));
        }
        if ($any !== []) {
            $verbs[] = $mention . ' ' . self::said($any, self::t('or'));
        }
        if ($negative !== []) {
            $verbs[] = $notMention . ' ' . self::said($negative, self::t('or'));
        }

        $filters = array_column(self::filterPieces((array) ($dsl['filters'] ?? [])), 'text');

        return [$verbs, $filters];
    }

    /**
     * A query's filters as said, each with its key: "בתיקייה «אבטלה»".
     *
     * @param  array<string, mixed>  $f
     * @return list<array{filter: string, text: string}>
     */
    private static function filterPieces(array $f): array
    {
        $pieces = [];
        if (($f['folders'] ?? []) !== []) {
            $pieces[] = ['filter' => 'folders', 'text' => count($f['folders']) === 1 ? self::t('folder', ['folder' => $f['folders'][0]]) : self::t('folders', ['folders' => self::quoted($f['folders'], ', ')])];
        }
        if (($f['form_codes'] ?? []) !== []) {
            $pieces[] = ['filter' => 'form_codes', 'text' => count($f['form_codes']) === 1 ? self::t('form_code', ['code' => $f['form_codes'][0]]) : self::t('form_codes', ['codes' => implode(', ', $f['form_codes'])])];
        }
        if (($f['language'] ?? null) !== null) {
            $pieces[] = ['filter' => 'language', 'text' => self::t('language_' . $f['language'])];
        }
        // Every format is no limit at all, and goes unsaid.
        if (($f['doc_type'] ?? []) !== [] && array_diff(\App\Models\Studio\StudioDocument::FORMATS, $f['doc_type']) !== []) {
            $pieces[] = ['filter' => 'doc_type', 'text' => self::t('doc_type', ['types' => implode(', ', array_map('strtoupper', $f['doc_type']))])];
        }
        if (($f['tagged'] ?? null) !== null) {
            $pieces[] = ['filter' => 'tagged', 'text' => self::t($f['tagged'] ? 'tagged' : 'untagged')];
        }
        if (($f['has_old_logo'] ?? null) !== null) {
            $pieces[] = ['filter' => 'has_old_logo', 'text' => self::t($f['has_old_logo'] ? 'old_logo' : 'no_old_logo')];
        }
        if (($f['version_year_lte'] ?? null) !== null) {
            $pieces[] = ['filter' => 'version_year_lte', 'text' => self::t('year_lte', ['year' => $f['version_year_lte']])];
        }
        if (($f['version_year_gte'] ?? null) !== null) {
            $pieces[] = ['filter' => 'version_year_gte', 'text' => self::t('year_gte', ['year' => $f['version_year_gte']])];
        }

        return $pieces;
    }

    /**
     * The answer as one short sentence, in pieces in reading order, so the
     * client can show its phrases as chips within it: "251 טפסים מזכירים
     * «ביטוח לאומי» ולא «הביטוח הלאומי»". `count` is the subject ("251
     * טפסים", "טופס אחד", "אין טפסים"), `filter` a filter as said (with its
     * key), `phrase` a condition's words with where it is in the query
     * (`condition`: all, not or any, and its `index` in `all` or `any`), and
     * `text` the words between them; a piece with `attach` is written against
     * the next one ("ו«…»"). Empty for an answer said another way (wordings,
     * sorted, by folder, the whole library, one form by its number):
     * `answer_he` says those.
     *
     * @return list<array<string, mixed>>
     */
    public static function tokens(array $dsl, int $count): array
    {
        if (isset($dsl['sort']) || isset($dsl['group_by']) || ($dsl['variants_of'] ?? null) !== null
            || self::wholeLibrary($dsl) || count($dsl['filters']['form_codes'] ?? []) === 1) {
            return [];
        }

        $one = $count === 1;
        $relative = $count === 0 ? 'ש' : '';
        $tokens = [['kind' => 'count', 'text' => match (true) {
            $count === 0 => self::t('no_forms'),
            $one => self::t('one'),
            default => self::t('count_forms', ['count' => $count]),
        }]];
        foreach (self::filterPieces((array) ($dsl['filters'] ?? [])) as $piece) {
            $tokens[] = ['kind' => 'filter'] + $piece;
        }

        // A term's equivalents in the library's other language go with it, each a chip of its own.
        $with = static fn (array $term) => ($term['equivalents'] ?? []) === [] ? [] : ['equivalents' => array_values(array_map(
            static fn (array $equivalent, int $position) => ['position' => $position, 'language' => $equivalent['language'], 'text' => $equivalent['phrase'], 'count' => $equivalent['count'] ?? null],
            $term['equivalents'],
            array_keys($term['equivalents']),
        ))];
        $groups = [[], [], []];
        foreach (array_values($dsl['all'] ?? []) as $index => $item) {
            if (isset($item['not'])) {
                $groups[2][] = ['index' => $index, 'text' => $item['not']['phrase'], 'condition' => 'not'] + $with($item['not']);
            } else {
                $groups[0][] = ['index' => $index, 'text' => $item['phrase'], 'condition' => 'all'] + $with($item);
            }
        }
        foreach (array_values($dsl['any'] ?? []) as $index => $item) {
            $groups[1][] = ['index' => $index, 'text' => $item['phrase'], 'condition' => 'any'] + $with($item);
        }

        $said = false;
        foreach ($groups as $group => $phrases) {
            if ($phrases === []) {
                continue;
            }
            $verb = self::t($one ? 'mentions' : 'mention');
            $tokens[] = ['kind' => 'text', 'text' => match (true) {
                $group === 2 && $said => self::t('and_not'),
                $group === 2 => $relative . self::t($one ? 'not_short_one' : 'not_short'),
                $said => self::t('and') . $verb,
                default => $relative . $verb,
            }];
            foreach ($phrases as $position => $phrase) {
                if ($position > 0) {
                    $tokens[] = $group === 0
                        ? ['kind' => 'text', 'text' => self::t('and'), 'attach' => true]
                        : ['kind' => 'text', 'text' => trim(self::t('or'))];
                }
                $tokens[] = ['kind' => 'phrase'] + $phrase;
            }
            $said = true;
        }
        // Matched in one of the library's languages only: said, as a filter is.
        if (count($dsl['languages'] ?? []) === 1) {
            $tokens[] = ['kind' => 'filter', 'filter' => 'languages', 'text' => self::t('only_' . $dsl['languages'][0])];
        }

        return $tokens;
    }

    /**
     * @param  list<string>  $verbs
     * @param  list<string>  $filters
     */
    private static function reading(array $verbs, array $filters, bool $plural, bool $relative): string
    {
        if ($verbs === []) {
            return implode(', ', $filters);
        }

        $text = ($relative ? 'ש' : '') . $verbs[0];
        foreach (array_slice($verbs, 1) as $verb) {
            $text .= ' ו' . $verb;
        }

        return $filters === [] ? $text : $text . ' (' . implode(', ', $filters) . ')';
    }

    /**
     * Terms as said, each with its equivalent in the library's other language
     * when it has one: «"המוסד לביטוח לאומי" (ובערבית "مؤسسة التأمين الوطني")».
     *
     * @param  list<array<string, mixed>>  $terms
     */
    private static function said(array $terms, string $glue): string
    {
        $labels = array_map(static function (array $term): string {
            $label = StudioHebrew::quote((string) $term['phrase']);
            foreach (['ar', 'he'] as $language) {
                $equivalents = array_column(array_filter((array) ($term['equivalents'] ?? []), static fn (array $equivalent) => $equivalent['language'] === $language), 'phrase');
                if ($equivalents !== []) {
                    $label .= ' ' . self::t('equivalent_' . $language, ['phrase' => implode(', ', array_map(StudioHebrew::quote(...), $equivalents))]);
                }
            }

            return $label;
        }, $terms);
        if (count($labels) <= 1 || str_contains($glue, ',')) {
            return implode($glue, $labels);
        }
        $last = array_pop($labels);

        return implode(', ', $labels) . ' ' . $glue . $last;
    }

    /**
     * The forms counted by the language they say it in, each form once, so
     * the parts add up to the count: «142 טפסים: 120 בעברית · 18 בערבית ·
     * 4 בשתי השפות», the last only when some say it in both; «18 טפסים
     * בערבית» when it was narrowed to one.
     *
     * @param  array{he: int, ar: int, both: int}  $byLanguage
     * @param  list<string>|null  $only
     */
    public static function languages(array $byLanguage, ?array $only = null): string
    {
        $count = array_map(static fn (string $language) => (int) ($byLanguage[$language] ?? 0), ['he' => 'he', 'ar' => 'ar', 'both' => 'both']);
        $total = array_sum($count);
        if ($only !== null && count($only) === 1) {
            return StudioHebrew::trans('studio.query.forms_in_' . $only[0], [], $total);
        }

        $parts = [self::t('in_he', ['count' => $count['he']]), self::t('in_ar', ['count' => $count['ar']])];
        if ($count['both'] > 0) {
            $parts[] = self::t('in_both', ['count' => $count['both']]);
        }

        return StudioHebrew::trans('studio.query.forms_split', ['parts' => implode(' · ', $parts)], $total);
    }

    /**
     * @param  list<string>  $phrases
     */
    private static function quoted(array $phrases, string $glue): string
    {
        $quoted = array_map(StudioHebrew::quote(...), $phrases);
        if (count($quoted) <= 1 || str_contains($glue, ',')) {
            return implode($glue, $quoted);
        }

        $last = array_pop($quoted);

        return implode(', ', $quoted) . ' ' . $glue . $last;
    }

    private static function t(string $key, array $replace = []): string
    {
        return StudioHebrew::trans('studio.query.' . $key, $replace);
    }
}
