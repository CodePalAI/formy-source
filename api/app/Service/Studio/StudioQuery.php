<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use InvalidArgumentException;

/**
 * The studio's small query language, and the code that runs it.
 *
 * A question in the chat and a library check are both a query: documents
 * that match every `all` condition, at least one `any` condition (when there
 * are any) and no `none` condition. A condition is a literal phrase (with a
 * morphology the matcher expands — a model never writes a pattern) or a
 * document field. Every count, list and snippet comes from here, over the
 * documents' stored text and fields; nothing is estimated.
 *
 *   {"all": [{"type": "phrase", "phrase": "פקס", "morphology": "he_prefixes"}],
 *    "any": [],
 *    "none": [{"type": "phrase", "phrase": "וואטסאפ", "morphology": "he_prefixes"}]}
 */
class StudioQuery
{
    public const MORPHOLOGIES = ['none', 'he_prefixes', 'he_definite_np', 'digits_flexible', StudioArabic::MORPHOLOGY];

    /** Condition types: a phrase, or a document field. */
    public const TYPES = ['phrase', 'folder', 'language', 'format', 'tagged', 'old_logo', 'version_year_before', 'version_year_from', 'form_code'];

    public const MAX_CONDITIONS = 12;

    /** The languages a phrase is said in, and matched in: Hebrew, Arabic. */
    public const MATCH_LANGUAGES = ['he', 'ar'];

    /** The most other-language equivalents one phrase is matched with. */
    public const MAX_ALTERNATIVES = 3;

    private const SNIPPETS_PER_DOCUMENT = 3;

    private const SNIPPET_CHARS = 45;

    public function __construct(private StudioTextAnalyzer $analyzer)
    {
    }

    /**
     * A query in canonical form, or the reasons it is not one.
     *
     * @return array{all: list<array<string, mixed>>, any: list<array<string, mixed>>, none: list<array<string, mixed>>}
     *
     * @throws InvalidArgumentException with every problem found, one per line
     */
    public static function normalize(array $query): array
    {
        $errors = [];
        $out = ['all' => [], 'any' => [], 'none' => [], 'folders' => [], 'formats' => []];

        // Either of these folders / formats: an OR of their own, next to `any`.
        foreach ((array) ($query['folders'] ?? []) as $folder) {
            $folder = is_string($folder) ? trim($folder, " /\t\n") : '';
            if ($folder !== '') {
                $out['folders'][] = mb_substr($folder, 0, 500);
            }
        }
        foreach ((array) ($query['formats'] ?? []) as $format) {
            if (in_array($format, StudioDocument::FORMATS, true)) {
                $out['formats'][] = $format;
            } else {
                $errors[] = 'unknown format ' . json_encode($format);
            }
        }
        $out['folders'] = array_values(array_unique($out['folders']));
        $out['formats'] = array_values(array_unique($out['formats']));

        // Either of these form numbers; kept only when asked for, so the
        // canonical form (and every check's signature) is unchanged without.
        $codes = [];
        foreach ((array) ($query['form_codes'] ?? []) as $code) {
            $normal = is_string($code) || is_int($code) ? self::formCode((string) $code) : null;
            if ($normal === null) {
                $errors[] = 'unknown form code ' . json_encode($code, JSON_UNESCAPED_UNICODE);
            } else {
                $codes[] = $normal;
            }
        }
        if ($codes !== []) {
            $out['form_codes'] = array_values(array_unique($codes));
        }

        // The languages a phrase is matched in ("רק בעברית"): kept only when narrowed,
        // so the canonical form (and every check's signature) is unchanged without.
        $languages = array_values(array_unique(array_filter((array) ($query['languages'] ?? []), static fn ($language) => in_array($language, self::MATCH_LANGUAGES, true))));
        if ($languages !== [] && count($languages) < count(self::MATCH_LANGUAGES)) {
            $out['languages'] = $languages;
        }

        foreach (['all', 'any', 'none'] as $group) {
            foreach ((array) ($query[$group] ?? []) as $index => $condition) {
                if (! is_array($condition)) {
                    $errors[] = "{$group}[{$index}] is not a condition";

                    continue;
                }

                try {
                    $out[$group][] = self::condition($condition);
                } catch (InvalidArgumentException $exception) {
                    $errors[] = "{$group}[{$index}]: " . $exception->getMessage();
                }
            }
        }

        if (count($out['all']) + count($out['any']) + count($out['none']) > self::MAX_CONDITIONS) {
            $errors[] = 'more than ' . self::MAX_CONDITIONS . ' conditions';
        }

        if ($errors !== []) {
            throw new InvalidArgumentException(implode("\n", $errors));
        }

        return $out;
    }

    /**
     * A form's number as the library keeps it: "בל/972", "בל 972", "972/בל"
     * and "972" are all "972"; a letter suffix stays ("972א"). Null when it
     * is not a form number.
     */
    public static function formCode(string $code): ?string
    {
        $code = (string) preg_replace('/^\s*(?:טופס\s*)?(?:בל\s*\/?\s*)?|\s*\/?\s*בל\s*$/u', '', trim($code));
        $code = (string) preg_replace('/\s+/u', '', $code);

        return preg_match('/^\d{1,6}[א-ת]?$/u', $code) === 1 ? mb_strtolower($code) : null;
    }

    /** Does the query read any document's text? */
    public static function readsText(array $query): bool
    {
        foreach (['all', 'any', 'none'] as $group) {
            foreach ($query[$group] ?? [] as $condition) {
                if (($condition['type'] ?? null) === 'phrase') {
                    return true;
                }
            }
        }

        return false;
    }

    /** A stable fingerprint of what a query asks, to tell two checks apart. */
    public static function signature(array $query): string
    {
        $canonical = self::normalize($query);
        foreach ($canonical as &$group) {
            usort($group, static fn ($a, $b) => strcmp((string) json_encode($a), (string) json_encode($b)));
        }
        unset($group);

        return hash('sha256', json_encode($canonical, JSON_UNESCAPED_UNICODE));
    }

    /**
     * Run one query over a workspace's library, or over a selection of it.
     *
     * @param  list<string>|null  $scope  document ids; null for the whole library
     * @return array{count: int, total: int, ids: list<string>, documents: array<string, array{match_count: int, snippets: list<array{text: string, highlights: list<array{int, int}>}>}>, versions: array<string, ?int>}
     */
    public function run(int $workspaceId, array $query, ?array $scope = null, int $withSnippets = 0): array
    {
        return $this->runMany($workspaceId, ['q' => $query], $scope, $withSnippets)['q'];
    }

    /**
     * Run several queries over one read of the library.
     *
     * @param  array<string, array<string, mixed>>  $queries
     * @param  list<string>|null  $scope
     * @param  array<string, array<string, mixed>>|null  $documents  the library as {@see self::documents()} read it, to count over that read rather than a new one
     * @return array<string, array{count: int, total: int, ids: list<string>, documents: array<string, array<string, mixed>>, versions: array<string, ?int>}>
     */
    public function runMany(int $workspaceId, array $queries, ?array $scope = null, int $withSnippets = 0, ?array $documents = null): array
    {
        $queries = array_map([self::class, 'normalize'], $queries);
        $library = $this->library($workspaceId, $scope, array_filter($queries, [self::class, 'readsText']) !== [], $documents);
        $results = [];

        foreach ($queries as $key => $query) {
            $results[$key] = $this->evaluate($library, $query, $withSnippets);
        }

        return $results;
    }

    /**
     * @param  array{documents: array<string, array<string, mixed>>, texts: array<string, string>}  $library
     * @return array{count: int, total: int, ids: list<string>, documents: array<string, array<string, mixed>>, versions: array<string, ?int>}
     */
    private function evaluate(array $library, array $query, int $withSnippets): array
    {
        // Each phrase, and each of its equivalents, with the language it is matched in:
        // Hebrew over the text as stored, Arabic over its folded copy, as the engine does.
        $regexes = [];
        $bilingual = false;
        foreach (['all', 'any', 'none'] as $group) {
            foreach ($query[$group] as $index => $condition) {
                if ($condition['type'] !== 'phrase') {
                    continue;
                }
                foreach ([['phrase' => $condition['phrase'], 'morphology' => $condition['morphology']], ...($condition['alternatives'] ?? [])] as $said) {
                    $arabic = StudioArabic::isArabic($said['phrase']);
                    $bilingual = $bilingual || $arabic || isset($condition['alternatives']);
                    $language = $arabic ? 'ar' : 'he';
                    if (isset($query['languages']) && ! in_array($language, $query['languages'], true)) {
                        continue;
                    }
                    $regexes["{$group}.{$index}"][] = [
                        'language' => $language,
                        'regex' => $arabic ? StudioArabic::phraseRegex($said['phrase']) : $this->analyzer->phraseRegex($said['phrase'], $said['morphology'], $condition['whole_word']),
                    ];
                }
            }
        }

        $ids = [];
        $documents = [];
        $versions = [];
        // The forms counted, each once: said in Hebrew only, in Arabic only, or in both.
        $byLanguage = ['he' => 0, 'ar' => 0, 'both' => 0];
        $arabicOnly = [];

        foreach ($library['documents'] as $id => $document) {
            if ($query['folders'] !== [] && ! collect($query['folders'])->contains(
                static fn (string $folder) => $document['folder'] === $folder || str_starts_with($document['folder'], $folder . '/'),
            )) {
                continue;
            }
            if ($query['formats'] !== [] && ! in_array($document['format'], $query['formats'], true)) {
                continue;
            }
            if (($query['form_codes'] ?? []) !== [] && ! in_array(self::formCode((string) $document['form_code']), $query['form_codes'], true)) {
                continue;
            }

            $text = $library['texts'][$id] ?? '';
            $folded = null;
            $spans = [];
            $said = [];

            $holds = function (string $group, int $index, array $condition) use ($document, $text, &$folded, $regexes, &$spans, &$said): bool {
                if ($condition['type'] !== 'phrase') {
                    return self::fieldHolds($document, $condition);
                }
                if ($text === '') {
                    return false;
                }
                $held = false;
                foreach ($regexes["{$group}.{$index}"] ?? [] as $regex) {
                    $haystack = $regex['language'] === 'ar' ? ($folded ??= StudioArabic::has($text) ? StudioArabic::fold($text) : '') : $text;
                    if ($haystack === '' || ! preg_match_all($regex['regex'], $haystack, $found, PREG_OFFSET_CAPTURE)) {
                        continue;
                    }
                    $held = true;
                    if ($group !== 'none') {
                        $said[$regex['language']] = true;
                        foreach ($found[0] as [$match, $offset]) {
                            $spans[] = [$offset, $offset + strlen($match), $regex['language'] === 'ar'];
                        }
                    }
                }

                return $held;
            };

            foreach ($query['all'] as $index => $condition) {
                if (! $holds('all', $index, $condition)) {
                    continue 2;
                }
            }

            if ($query['any'] !== []) {
                $anyHolds = false;
                foreach ($query['any'] as $index => $condition) {
                    $anyHolds = $holds('any', $index, $condition) || $anyHolds;
                }
                if (! $anyHolds) {
                    continue;
                }
            }

            foreach ($query['none'] as $index => $condition) {
                if ($holds('none', $index, $condition)) {
                    continue 2;
                }
            }

            $ids[] = $id;
            $versions[$id] = $document['version_year'];
            if ($bilingual) {
                // A form that holds the question without saying it (a `none` phrase): by its own language.
                $languages = $said !== [] ? array_keys($said) : match ($document['language']) {
                    'ar' => ['ar'],
                    'mixed' => ['he', 'ar'],
                    default => ['he'],
                };
                $byLanguage[count($languages) > 1 ? 'both' : $languages[0]]++;
                if ($languages === ['ar']) {
                    $arabicOnly[] = $id;
                }
            }
            usort($spans, static fn (array $a, array $b) => [$a[2], $a[0]] <=> [$b[2], $b[0]]);
            // What is shown of an Arabic match is the form's own text, not its folded copy.
            $shown = count($ids) <= $withSnippets ? array_slice($spans, 0, self::SNIPPETS_PER_DOCUMENT) : [];
            $arabic = array_keys(array_filter($shown, static fn (array $span) => $span[2]));
            foreach (StudioArabic::sourceSpans($text, array_map(static fn (int $at) => $shown[$at], $arabic)) as $position => $span) {
                $shown[$arabic[$position]] = $span;
            }
            $documents[$id] = [
                'match_count' => count($spans),
                'snippets' => array_map(fn (array $span) => $this->snippet($text, $span[0], $span[1]), $shown),
            ];
            // In which of the library's languages it said what was asked.
            if ($bilingual) {
                $documents[$id]['languages'] = array_values(array_intersect(self::MATCH_LANGUAGES, array_keys($said)));
            }
        }

        return [
            'count' => count($ids),
            'total' => count($library['documents']),
            'ids' => $ids,
            'documents' => $documents,
            'versions' => $versions,
        ] + ($bilingual ? ['by_language' => $byLanguage, 'arabic_only' => $arabicOnly] : []);
    }

    /**
     * The documents a query can see, read once: the fields it filters on, the
     * version whose text it reads, and whether that text has been read yet
     * (`inspection_status`: a version's text is written once, when it is
     * read, so this and the version name the text exactly). Two reads that
     * are the same give the same counts.
     *
     * @param  list<string>|null  $scope
     * @return array<string, array<string, mixed>>
     */
    public function documents(int $workspaceId, ?array $scope = null): array
    {
        $query = StudioDocument::forWorkspace($workspaceId)
            ->whereNotNull('current_version_id')
            ->orderBy('title')
            ->orderBy('id');

        if ($scope !== null) {
            $query->whereIn('id', $scope);
        }

        $documents = [];
        foreach ($query->get(['id', 'folder', 'language', 'format', 'tagged', 'has_old_logo', 'version_label', 'form_code', 'current_version_id', 'inspection_status']) as $document) {
            $documents[(string) $document->id] = [
                'folder' => (string) $document->folder,
                'language' => $document->language,
                'format' => $document->format,
                'tagged' => $document->tagged,
                'old_logo' => (bool) $document->has_old_logo,
                'version_year' => StudioTextAnalyzer::yearOf($document->version_label),
                'form_code' => $document->form_code,
                'version_id' => $document->current_version_id,
                'inspection_status' => $document->inspection_status,
            ];
        }

        return $documents;
    }

    /**
     * The documents a query can see ({@see self::documents()}, or the read
     * given) and, when a condition reads text, each one's current text.
     * Documents still being read have no text yet and match no phrase.
     *
     * @param  list<string>|null  $scope
     * @param  array<string, array<string, mixed>>|null  $documents
     * @return array{documents: array<string, array<string, mixed>>, texts: array<string, string>}
     */
    private function library(int $workspaceId, ?array $scope, bool $withText, ?array $documents = null): array
    {
        $documents ??= $this->documents($workspaceId, $scope);

        $texts = [];
        if ($withText && $documents !== []) {
            $versionToDocument = [];
            foreach ($documents as $id => $document) {
                $versionToDocument[(string) $document['version_id']] = $id;
            }

            foreach (array_chunk(array_keys($versionToDocument), 500) as $chunk) {
                foreach (StudioDocumentVersion::query()->whereIn('id', $chunk)->get(['id', 'text_excerpt']) as $version) {
                    $texts[$versionToDocument[(string) $version->id]] = (string) $version->text_excerpt;
                }
            }
        }

        return ['documents' => $documents, 'texts' => $texts];
    }

    /**
     * @param  array<string, mixed>  $document
     * @param  array<string, mixed>  $condition
     */
    private static function fieldHolds(array $document, array $condition): bool
    {
        return match ($condition['type']) {
            'folder' => $document['folder'] === $condition['value'] || str_starts_with($document['folder'], $condition['value'] . '/'),
            'language' => in_array($document['language'], StudioDocument::languagesFor((string) $condition['value']), true),
            'format' => $document['format'] === $condition['value'],
            'tagged' => $document['format'] === 'pdf' && $document['tagged'] === $condition['value'],
            'old_logo' => $document['old_logo'] === $condition['value'],
            'version_year_before' => $document['version_year'] !== null && $document['version_year'] < $condition['year'],
            'version_year_from' => $document['version_year'] !== null && $document['version_year'] >= $condition['year'],
            'form_code' => $document['form_code'] !== null && self::formCode((string) $document['form_code']) === self::formCode((string) $condition['value']),
            default => false,
        };
    }

    /**
     * @return array<string, mixed>
     */
    private static function condition(array $condition): array
    {
        $type = $condition['type'] ?? null;
        if (! in_array($type, self::TYPES, true)) {
            throw new InvalidArgumentException('unknown condition type ' . json_encode($type));
        }

        if ($type === 'phrase') {
            $phrase = StudioTextAnalyzer::canonical((string) ($condition['phrase'] ?? ''));
            $morphology = $condition['morphology'] ?? 'none';

            if ($phrase === '' || mb_strlen($phrase) > 120) {
                throw new InvalidArgumentException('a phrase needs 1 to 120 characters');
            }
            if (! in_array($morphology, self::MORPHOLOGIES, true)) {
                throw new InvalidArgumentException('unknown morphology ' . json_encode($morphology));
            }
            // Arabic is matched as Arabic whatever it is said with; Hebrew never as Arabic.
            if ($morphology === StudioArabic::MORPHOLOGY && ! StudioArabic::isArabic($phrase)) {
                $morphology = 'none';
            }
            // Alternatives belong in `any`; anything pattern-like means a model wrote a regex.
            if (preg_match('/\||\\\\[a-zA-Z]|\.[*+?]|\(\?|\[\^|^\^|\$$/u', $phrase) === 1) {
                throw new InvalidArgumentException('a phrase is literal text, not a pattern');
            }

            $out = ['type' => 'phrase', 'phrase' => $phrase, 'morphology' => $morphology, 'whole_word' => ($condition['whole_word'] ?? true) !== false];

            // The same thing in the library's other language («مؤسسة التأمين الوطني» for
            // «המוסד לביטוח לאומי»): a form saying either holds the condition. Kept only when
            // there is one, so the canonical form is unchanged without.
            $alternatives = [];
            foreach (array_slice((array) ($condition['alternatives'] ?? []), 0, self::MAX_ALTERNATIVES) as $alternative) {
                $text = is_array($alternative) ? StudioTextAnalyzer::canonical((string) ($alternative['phrase'] ?? '')) : '';
                if ($text === '' || mb_strlen($text) > 120 || preg_match('/\||\\\\[a-zA-Z]|\.[*+?]|\(\?|\[\^|^\^|\$$/u', $text) === 1) {
                    throw new InvalidArgumentException('an alternative is literal text of 1 to 120 characters');
                }
                $alternatives[] = ['phrase' => $text, 'morphology' => StudioArabic::isArabic($text) ? StudioArabic::MORPHOLOGY
                    : (in_array($alternative['morphology'] ?? null, self::MORPHOLOGIES, true) && $alternative['morphology'] !== StudioArabic::MORPHOLOGY ? $alternative['morphology'] : 'he_prefixes')];
            }
            if ($alternatives !== []) {
                $out['alternatives'] = $alternatives;
            }

            return $out;
        }

        if (in_array($type, ['version_year_before', 'version_year_from'], true)) {
            $year = $condition['year'] ?? $condition['value'] ?? null;
            if (! is_numeric($year) || (int) $year < 1950 || (int) $year > 2100) {
                throw new InvalidArgumentException("{$type} needs a year");
            }

            return ['type' => $type, 'year' => (int) $year];
        }

        if (in_array($type, ['tagged', 'old_logo'], true)) {
            $value = $condition['value'] ?? true;

            return ['type' => $type, 'value' => ! in_array($value, [false, 'false', '0', 0, 'no'], true)];
        }

        $value = trim((string) ($condition['value'] ?? ''), " /\t\n");
        if ($value === '') {
            throw new InvalidArgumentException("{$type} needs a value");
        }

        return ['type' => $type, 'value' => match ($type) {
            'format' => in_array(strtolower($value), StudioDocument::FORMATS, true) ? strtolower($value) : throw new InvalidArgumentException('unknown format ' . $value),
            'language' => in_array(strtolower($value), StudioDocument::LANGUAGES, true) ? strtolower($value) : throw new InvalidArgumentException('unknown language ' . $value),
            default => mb_substr($value, 0, 500),
        }];
    }

    /**
     * About {@see SNIPPET_CHARS} characters either side of a match, on one
     * line, with the match's place as UTF-16 offsets (how a browser slices).
     *
     * @return array{text: string, highlights: list<array{int, int}>}
     */
    private function snippet(string $text, int $start, int $end): array
    {
        $flat = static fn (string $part) => (string) preg_replace('/[\s\x{00A0}\x{200B}-\x{200F}\x{202F}\x{2060}]+/u', ' ', mb_scrub($part));

        $before = $flat(substr($text, max(0, $start - 300), min(300, $start)));
        $after = $flat(substr($text, $end, 300));
        $match = $flat(substr($text, $start, $end - $start));

        $head = mb_strlen($before) > self::SNIPPET_CHARS;
        $tail = mb_strlen($after) > self::SNIPPET_CHARS;
        $before = ltrim(mb_substr($before, -self::SNIPPET_CHARS));
        $after = rtrim(mb_substr($after, 0, self::SNIPPET_CHARS));

        // Start and end on whole words where the cut fell mid-word.
        if ($head && ($space = mb_strpos($before, ' ')) !== false && $space < 20) {
            $before = mb_substr($before, $space + 1);
        }
        if ($tail && ($space = mb_strrpos($after, ' ')) !== false && $space > mb_strlen($after) - 20) {
            $after = mb_substr($after, 0, $space);
        }

        $prefix = ($head ? '…' : '') . $before;
        $from = self::utf16Length($prefix);

        return [
            'text' => $prefix . $match . $after . ($tail ? '…' : ''),
            'highlights' => [[$from, $from + self::utf16Length($match)]],
        ];
    }

    public static function utf16Length(string $text): int
    {
        return intdiv(strlen((string) mb_convert_encoding($text, 'UTF-16LE', 'UTF-8')), 2);
    }
}
