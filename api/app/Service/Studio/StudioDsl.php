<?php

namespace App\Service\Studio;

use InvalidArgumentException;

/**
 * The query language as the client and the model see it (SPEC v2.1 §2):
 *
 *   {"all": [{"phrase": "פקס", "morphology": "he_prefixes"}, {"not": {"phrase": "וואטסאפ"}}],
 *    "any": [],
 *    "variants_of": null,
 *    "filters": {"folders": [], "form_codes": [], "language": null, "doc_type": [], "tagged": null,
 *                "has_old_logo": null, "version_year_lte": null, "version_year_gte": null},
 *    "sort": {"order": "oldest", "limit": 1},   (optional: by the version date printed on the forms)
 *    "group_by": "folder"}                      (optional: counted per folder)
 *
 * Normalised here and translated to the executor's form ({@see StudioQuery}).
 * `variants_of` asks how a thing is worded: each wording is counted on its
 * own, and the documents with two or more wordings are named.
 */
class StudioDsl
{
    public const FILTERS = ['folders', 'form_codes', 'language', 'doc_type', 'tagged', 'has_old_logo', 'version_year_lte', 'version_year_gte'];

    public const SORT_ORDERS = ['oldest', 'newest'];

    /** The forms a sorted answer names unless the request says how many. */
    public const SORTED = 5;

    private const MAX_SORTED = 10;

    private const MAX_VARIANTS = 8;

    /** How much of the library a phrase's morphology reads, least first: the article dropping after ב/ל/כ reads the most. */
    private const BREADTH = ['none' => 0, StudioArabic::MORPHOLOGY => 0, 'he_prefixes' => 1, 'he_definite_np' => 2];

    /**
     * @return array{all: list<array<string, mixed>>, any: list<array<string, mixed>>, variants_of: ?list<string>, filters: array<string, mixed>, sort?: array{order: string, limit: int}, group_by?: string}
     *
     * @throws InvalidArgumentException every problem, one per line
     */
    public static function normalize(array $dsl): array
    {
        $errors = [];
        $phrase = static function (mixed $item, string $where) use (&$errors): ?array {
            if (! is_array($item) || ! is_string($item['phrase'] ?? null) || trim($item['phrase']) === '') {
                $errors[] = "{$where}: a phrase is needed";

                return null;
            }

            $morphology = $item['morphology'] ?? null;
            if ($morphology !== null && ! in_array($morphology, ['none', 'he_prefixes', 'he_definite_np', StudioArabic::MORPHOLOGY], true)) {
                $errors[] = "{$where}: unknown morphology " . json_encode($morphology);

                return null;
            }

            $text = StudioTextAnalyzer::canonical(\Normalizer::normalize($item['phrase'], \Normalizer::FORM_C) ?: $item['phrase']);

            $out = [
                'phrase' => $text,
                'morphology' => $morphology ?? self::defaultMorphology($text),
                'digits_flexible' => (bool) ($item['digits_flexible'] ?? StudioPlan::looksLikeNumber($text)),
            ];
            // The same thing in the library's other language, as the library prints it: a form
            // saying either matches. Kept only when there is one.
            $equivalents = self::equivalents($item['equivalents'] ?? [], $text);
            if ($equivalents !== []) {
                $out['equivalents'] = $equivalents;
            }

            return $out;
        };

        $all = [];
        foreach (array_values((array) ($dsl['all'] ?? [])) as $index => $item) {
            if (is_array($item) && is_array($item['not'] ?? null)) {
                // "X and not Y" written as one condition, a phrase with a
                // `not` (B's run of Tomer's question; DEMO-CHK's "not
                // וואטסאפ" alone): both, unless the phrase is the one not
                // mentioned.
                if (is_string($item['phrase'] ?? null) && trim($item['phrase']) !== ''
                    && ($found = $phrase($item, "all[{$index}]")) !== null
                    && mb_strtolower($found['phrase']) !== mb_strtolower(StudioTextAnalyzer::canonical((string) ($item['not']['phrase'] ?? '')))) {
                    $all[] = $found;
                }
                if (($not = $phrase($item['not'], "all[{$index}].not")) !== null) {
                    $all[] = ['not' => $not];
                }
            } elseif (($found = $phrase($item, "all[{$index}]")) !== null) {
                $all[] = $found;
            }
        }

        $any = [];
        foreach (array_values((array) ($dsl['any'] ?? [])) as $index => $item) {
            if (($found = $phrase($item, "any[{$index}]")) !== null) {
                $any[] = $found;
            }
        }
        // One condition per phrase and side, so no answer names one twice.
        $all = self::merged($all);
        $any = self::merged($any);

        $variants = null;
        if (is_array($dsl['variants_of'] ?? null) && $dsl['variants_of'] !== []) {
            $variants = array_values(array_unique(array_filter(array_map(
                static fn ($text) => is_string($text) ? StudioTextAnalyzer::canonical($text) : '',
                $dsl['variants_of'],
            ))));
            if (count($variants) < 2 || count($variants) > self::MAX_VARIANTS) {
                $errors[] = 'variants_of needs 2 to ' . self::MAX_VARIANTS . ' wordings';
            }
        }

        $filters = self::filters((array) ($dsl['filters'] ?? []), $errors);

        $out = ['all' => $all, 'any' => $any, 'variants_of' => $variants, 'filters' => $filters];

        // Matched in one of the library's languages only ("רק בעברית", "רק בערבית"): kept only when narrowed.
        $languages = array_values(array_unique(array_filter((array) ($dsl['languages'] ?? []), static fn ($language) => in_array($language, StudioQuery::MATCH_LANGUAGES, true))));
        if ($languages !== [] && count($languages) < count(StudioQuery::MATCH_LANGUAGES)) {
            $out['languages'] = $languages;
        }

        // In the order of the version date printed on the forms, or counted
        // per folder: kept only when asked for, so every other query, and
        // every check's signature, reads as before.
        if ($variants === null && is_array($dsl['sort'] ?? null)) {
            $order = $dsl['sort']['order'] ?? null;
            $limit = $dsl['sort']['limit'] ?? null;
            if (in_array($order, self::SORT_ORDERS, true)) {
                $out['sort'] = ['order' => $order, 'limit' => is_numeric($limit) ? max(1, min(self::MAX_SORTED, (int) $limit)) : self::SORTED];
            } else {
                $errors[] = 'sort.order is "oldest" or "newest"';
            }
        }
        if ($variants === null && ! isset($out['sort']) && ($dsl['group_by'] ?? null) !== null) {
            if ($dsl['group_by'] === 'folder') {
                $out['group_by'] = 'folder';
            } else {
                $errors[] = 'group_by is "folder" or null';
            }
        }

        try {
            StudioQuery::normalize(self::toQuery($out));
        } catch (InvalidArgumentException $exception) {
            $errors[] = $exception->getMessage();
        }

        if ($errors !== []) {
            throw new InvalidArgumentException(implode("\n", array_unique($errors)));
        }

        return $out;
    }

    /**
     * Conditions that say the same phrase on the same side (mentioned, not
     * mentioned, any of) as one: the first in place, with the broader
     * morphology of the two and digit layouts if either had them. Two
     * readings of one phrase are the same condition said twice (Tomer's
     * "ביטוח לאומי ולא הביטוח הלאומי", October 16, read «ביטוח לאומי»
     * twice).
     *
     * @param  list<array<string, mixed>>  $conditions
     * @return list<array<string, mixed>>
     */
    private static function merged(array $conditions): array
    {
        $out = [];
        $at = [];
        foreach ($conditions as $condition) {
            $not = isset($condition['not']);
            $term = $condition['not'] ?? $condition;
            $key = ($not ? 'not:' : 'with:') . mb_strtolower($term['phrase']);
            if (! isset($at[$key])) {
                $at[$key] = count($out);
                $out[] = $condition;

                continue;
            }

            $kept = $not ? $out[$at[$key]]['not'] : $out[$at[$key]];
            $merged = [
                'phrase' => $kept['phrase'],
                'morphology' => self::BREADTH[$term['morphology']] > self::BREADTH[$kept['morphology']] ? $term['morphology'] : $kept['morphology'],
                'digits_flexible' => $kept['digits_flexible'] || $term['digits_flexible'],
            ];
            $equivalents = $kept['equivalents'] ?? $term['equivalents'] ?? [];
            if ($equivalents !== []) {
                $merged['equivalents'] = $equivalents;
            }
            $out[$at[$key]] = $not ? ['not' => $merged] : $merged;
        }

        return $out;
    }

    /**
     * The executor's form. `variants_of` matches a document with any of the
     * wordings; their separate counts come from {@see variants()}.
     *
     * @return array<string, mixed>
     */
    public static function toQuery(array $dsl): array
    {
        $query = ['all' => [], 'any' => [], 'none' => [], 'folders' => $dsl['filters']['folders'] ?? [], 'formats' => $dsl['filters']['doc_type'] ?? []];
        if (($dsl['filters']['form_codes'] ?? []) !== []) {
            $query['form_codes'] = $dsl['filters']['form_codes'];
        }

        foreach ($dsl['all'] ?? [] as $item) {
            if (isset($item['not'])) {
                $query['none'][] = self::condition($item['not']);
            } else {
                $query['all'][] = self::condition($item);
            }
        }
        foreach ($dsl['any'] ?? [] as $item) {
            $query['any'][] = self::condition($item);
        }
        foreach ($dsl['variants_of'] ?? [] as $text) {
            $query['any'][] = self::condition(['phrase' => $text, 'morphology' => self::defaultMorphology($text), 'digits_flexible' => StudioPlan::looksLikeNumber($text)]);
        }
        if (($dsl['languages'] ?? []) !== []) {
            $query['languages'] = $dsl['languages'];
        }

        $filters = $dsl['filters'] ?? [];
        if (($filters['language'] ?? null) !== null) {
            $query['all'][] = ['type' => 'language', 'value' => $filters['language']];
        }
        if (($filters['tagged'] ?? null) !== null) {
            $query['all'][] = ['type' => 'tagged', 'value' => $filters['tagged']];
        }
        if (($filters['has_old_logo'] ?? null) !== null) {
            $query['all'][] = ['type' => 'old_logo', 'value' => $filters['has_old_logo']];
        }
        if (($filters['version_year_lte'] ?? null) !== null) {
            $query['all'][] = ['type' => 'version_year_before', 'year' => (int) $filters['version_year_lte'] + 1];
        }
        if (($filters['version_year_gte'] ?? null) !== null) {
            $query['all'][] = ['type' => 'version_year_from', 'year' => (int) $filters['version_year_gte']];
        }

        return $query;
    }

    /**
     * The DSL for an executor query — what checks defined by kind are shown as.
     *
     * @return array<string, mixed>
     */
    public static function fromQuery(array $query): array
    {
        $query = StudioQuery::normalize($query);
        $phrase = static fn (array $condition) => [
            'phrase' => $condition['phrase'],
            'morphology' => $condition['morphology'] === 'digits_flexible' ? 'none' : $condition['morphology'],
            'digits_flexible' => $condition['morphology'] === 'digits_flexible',
        ] + (($condition['alternatives'] ?? []) === [] ? [] : ['equivalents' => array_map(static fn (array $alternative) => [
            'language' => StudioArabic::isArabic($alternative['phrase']) ? 'ar' : 'he',
            'phrase' => $alternative['phrase'],
        ], $condition['alternatives'])]);
        $dsl = ['all' => [], 'any' => [], 'variants_of' => null, 'filters' => self::filters([], $errors)];
        $dsl['filters']['folders'] = $query['folders'];
        $dsl['filters']['form_codes'] = $query['form_codes'] ?? [];
        $dsl['filters']['doc_type'] = $query['formats'];

        foreach ($query['all'] as $condition) {
            match ($condition['type']) {
                'phrase' => $dsl['all'][] = $phrase($condition),
                'language' => $dsl['filters']['language'] = $condition['value'],
                'tagged' => $dsl['filters']['tagged'] = $condition['value'],
                'old_logo' => $dsl['filters']['has_old_logo'] = $condition['value'],
                'version_year_before' => $dsl['filters']['version_year_lte'] = $condition['year'] - 1,
                'version_year_from' => $dsl['filters']['version_year_gte'] = $condition['year'],
                'folder' => $dsl['filters']['folders'][] = $condition['value'],
                'format' => $dsl['filters']['doc_type'][] = $condition['value'],
                'form_code' => $dsl['filters']['form_codes'][] = $condition['value'],
                default => null,
            };
        }
        foreach ($query['any'] as $condition) {
            if ($condition['type'] === 'phrase') {
                $dsl['any'][] = $phrase($condition);
            }
        }
        foreach ($query['none'] as $condition) {
            if ($condition['type'] === 'phrase') {
                $dsl['all'][] = ['not' => $phrase($condition)];
            }
        }
        if (isset($query['languages'])) {
            $dsl['languages'] = $query['languages'];
        }

        return $dsl;
    }

    /**
     * How often each wording occurs, and the documents that use more than one.
     *
     * @param  array<string, string>  $texts  document id => text, the documents the query matched
     * @return array{variants: list<array{phrase: string, occurrences: int, documents: int, document_ids: list<string>}>, docs_with_2plus: array{count: int, document_ids: list<string>}}
     */
    public static function variants(StudioTextAnalyzer $analyzer, array $variantsOf, array $texts): array
    {
        // A longer wording claims its text first, so "תעודת זהות" is not
        // counted again inside every "מספר תעודת זהות": one printed wording
        // is one wording, and a form that prints only that one does not use
        // "more than one".
        $order = array_keys($variantsOf);
        usort($order, static fn (int $a, int $b) => mb_strlen($variantsOf[$b]) <=> mb_strlen($variantsOf[$a]) ?: $a <=> $b);

        $claimed = [];
        $found = [];
        foreach ($order as $index) {
            $text = $variantsOf[$index];
            $regex = $analyzer->phraseRegex($text, StudioPlan::looksLikeNumber($text) ? 'digits_flexible' : self::defaultMorphology($text));
            $found[$index] = ['occurrences' => 0, 'documents' => []];

            foreach ($texts as $id => $body) {
                if ($body === '' || ! preg_match_all($regex, $body, $matches, PREG_OFFSET_CAPTURE)) {
                    continue;
                }
                foreach ($matches[0] as [$value, $start]) {
                    $end = $start + strlen($value);
                    foreach ($claimed[$id] ?? [] as [$from, $to]) {
                        if ($start < $to && $end > $from) {
                            continue 2;
                        }
                    }
                    $claimed[$id][] = [$start, $end];
                    $found[$index]['occurrences']++;
                    $found[$index]['documents'][(string) $id] = true;
                }
            }
        }

        $rows = [];
        $wordingsPerDocument = [];
        foreach ($variantsOf as $index => $text) {
            $documents = array_keys($found[$index]['documents']);
            foreach ($documents as $id) {
                $wordingsPerDocument[$id] = ($wordingsPerDocument[$id] ?? 0) + 1;
            }
            $rows[] = ['phrase' => $text, 'occurrences' => $found[$index]['occurrences'], 'documents' => count($documents), 'document_ids' => array_map('strval', $documents)];
        }

        $mixed = array_values(array_map('strval', array_keys(array_filter($wordingsPerDocument, static fn (int $wordings) => $wordings >= 2))));

        return ['variants' => $rows, 'docs_with_2plus' => ['count' => count($mixed), 'document_ids' => $mixed]];
    }

    public static function defaultMorphology(string $phrase): string
    {
        return preg_match('/^[\x{05D0}-\x{05EA}]/u', $phrase) === 1 ? 'he_prefixes' : 'none';
    }

    /**
     * @param  list<string>  $errors
     * @return array<string, mixed>
     */
    private static function filters(array $filters, ?array &$errors): array
    {
        $errors ??= [];
        $unknown = array_diff(array_keys($filters), self::FILTERS);
        if ($unknown !== []) {
            $errors[] = 'unknown filter ' . implode(', ', $unknown);
        }

        $bool = static fn ($value) => $value === null ? null : ! in_array($value, [false, 'false', 0, '0'], true);
        $year = static function ($value) use (&$errors) {
            if ($value === null) {
                return null;
            }
            if (! is_numeric($value) || (int) $value < 1950 || (int) $value > 2100) {
                $errors[] = 'a version year must be between 1950 and 2100';

                return null;
            }

            return (int) $value;
        };

        $language = $filters['language'] ?? null;
        if ($language !== null && ! in_array($language, \App\Models\Studio\StudioDocument::LANGUAGES, true)) {
            $errors[] = 'unknown language ' . json_encode($language);
            $language = null;
        }

        $codes = [];
        foreach ((array) ($filters['form_codes'] ?? []) as $code) {
            $normal = is_string($code) || is_int($code) ? StudioQuery::formCode((string) $code) : null;
            if ($normal === null) {
                $errors[] = 'a form code is the form\'s number, e.g. "972" for "טופס 972"; got ' . json_encode($code, JSON_UNESCAPED_UNICODE);
            } else {
                $codes[] = $normal;
            }
        }

        return [
            'folders' => array_values(array_filter(array_map(static fn ($folder) => is_string($folder) ? trim($folder, " /\t\n") : '', (array) ($filters['folders'] ?? [])))),
            'form_codes' => array_values(array_unique($codes)),
            'language' => $language,
            'doc_type' => array_values(array_filter((array) ($filters['doc_type'] ?? []), 'is_string')),
            'tagged' => $bool($filters['tagged'] ?? null),
            'has_old_logo' => $bool($filters['has_old_logo'] ?? null),
            'version_year_lte' => $year($filters['version_year_lte'] ?? null),
            'version_year_gte' => $year($filters['version_year_gte'] ?? null),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private static function condition(array $item): array
    {
        return [
            'type' => 'phrase',
            'phrase' => $item['phrase'],
            'morphology' => ($item['digits_flexible'] ?? false) && StudioPlan::looksLikeNumber($item['phrase']) ? 'digits_flexible' : ($item['morphology'] ?? 'none'),
            'whole_word' => true,
        ] + (($item['equivalents'] ?? []) === [] ? [] : ['alternatives' => array_map(static fn (array $equivalent) => [
            'phrase' => $equivalent['phrase'],
            'morphology' => self::equivalentMorphology($equivalent),
        ], $item['equivalents'])]);
    }

    /**
     * How an equivalent is matched: Arabic by its own rules ({@see StudioArabic}); a
     * Hebrew name with its article («המוסד לביטוח לאומי») as a definite name, the
     * article dropping after ב/ל/כ («למוסד לביטוח לאומי»); other Hebrew as a phrase is.
     *
     * @param  array{language: string, phrase: string}  $equivalent
     */
    public static function equivalentMorphology(array $equivalent): string
    {
        if ($equivalent['language'] === 'ar') {
            return StudioArabic::MORPHOLOGY;
        }

        return preg_match('/^ה\p{Hebrew}{2}/u', $equivalent['phrase']) === 1 && str_contains($equivalent['phrase'], ' ')
            ? 'he_definite_np'
            : self::defaultMorphology($equivalent['phrase']);
    }

    /**
     * A phrase's equivalents in the library's other language: each its
     * language, its text, and how many forms say it when that was counted;
     * never the phrase itself, never two alike.
     *
     * @return list<array{language: string, phrase: string, count?: int}>
     */
    public static function equivalents(mixed $equivalents, string $of): array
    {
        $out = [];
        foreach (array_slice(is_array($equivalents) ? $equivalents : [], 0, StudioQuery::MAX_ALTERNATIVES) as $equivalent) {
            $text = is_array($equivalent) && is_string($equivalent['phrase'] ?? null) ? StudioTextAnalyzer::canonical($equivalent['phrase']) : '';
            if ($text === '' || mb_strlen($text) > 120 || mb_strtolower($text) === mb_strtolower($of)
                || in_array(mb_strtolower($text), array_map(static fn (array $kept) => mb_strtolower($kept['phrase']), $out), true)) {
                continue;
            }
            $language = in_array($equivalent['language'] ?? null, StudioQuery::MATCH_LANGUAGES, true) ? $equivalent['language'] : (StudioArabic::isArabic($text) ? 'ar' : 'he');
            $out[] = ['language' => $language, 'phrase' => $text] + (is_numeric($equivalent['count'] ?? null) ? ['count' => (int) $equivalent['count']] : []);
        }

        return $out;
    }
}
