<?php

namespace App\Service\Studio;

/**
 * The evidence a change is planned from: every phrase the request names,
 * looked up in the forms in scope, with a stable id for the phrase ("p1")
 * and for each way it is actually written ("p1.v2"), counts, a few contexts
 * and, when nothing matched, what is close.
 *
 * A plan cites these ids; the strings it changes are copied from here, so
 * a find is always text that is really in the forms.
 */
class StudioCandidates
{
    private const CONTEXTS = 3;

    private const VARIANTS = 10;

    private const LISTS = 4;

    public function __construct(private StudioTextAnalyzer $analyzer)
    {
    }

    /**
     * @param  array<string, string>  $texts  document id => text
     * @param  list<array{phrase: string, morphology?: ?string, digits_flexible?: ?bool}>  $phrases
     * @return list<array<string, mixed>>
     */
    public function build(array $texts, array $phrases): array
    {
        $table = [];
        $seen = [];
        // Read by document id, whatever order they came in: the examples,
        // and which of equal counts comes first, are the library's own.
        ksort($texts, SORT_STRING);

        foreach ($phrases as $item) {
            $phrase = StudioTextAnalyzer::canonical((string) ($item['phrase'] ?? ''));
            if ($phrase === '' || mb_strlen($phrase) > 120) {
                continue;
            }

            $digits = (bool) ($item['digits_flexible'] ?? StudioPlan::looksLikeNumber($phrase)) && StudioPlan::looksLikeNumber($phrase);
            $morphology = in_array($item['morphology'] ?? null, ['none', 'he_prefixes', 'he_definite_np'], true)
                ? $item['morphology']
                : StudioDsl::defaultMorphology($phrase);
            $key = $phrase . '|' . ($digits ? 'digits' : $morphology);
            if (isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;

            $id = 'p' . (count($table) + 1);
            $found = $this->search($texts, $phrase, $digits ? 'digits_flexible' : $morphology);

            $variants = [];
            foreach ($found['variants'] as $position => $variant) {
                $variants[] = ['id' => $id . '.v' . ($position + 1)] + $variant;
            }
            $lists = [];
            foreach ($digits ? [] : $this->lists($texts, $found['lists']) as $position => $list) {
                $lists[] = ['id' => $id . '.c' . ($position + 1)] + $list;
            }

            $table[] = [
                'id' => $id,
                'phrase' => $phrase,
                'morphology' => $morphology,
                'digits_flexible' => $digits,
                'occurrences' => $found['occurrences'],
                'documents' => count($found['document_ids']),
                'document_ids' => $found['document_ids'],
                'variants' => $variants,
                'lists' => $lists,
                'contexts' => $found['contexts'],
                'near_misses' => $found['occurrences'] === 0 ? $this->nearMisses($texts, $phrase) : [],
            ];
        }

        return $table;
    }

    /**
     * Every web address the forms print ("www.btl.gov.il"), most used first,
     * for "תעדכן את כתובת האתר" said without which: each written as forms
     * write it most, with its counts. An email's domain is not an address.
     *
     * @param  array<string, string>  $texts
     * @return list<array<string, mixed>>
     */
    public function webAddresses(array $texts, int $start = 1, int $limit = 8): array
    {
        $addresses = [];
        $pattern = '/(?<![\w.@\/\-])(?:https?:\/\/)?(?:www\.)?[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?)*\.(?:il|com|org|net|gov|info)(?![\w.\-]*@)(?:\/[^\s"\'<>()\[\],]*)?/iu';

        foreach ($texts as $id => $text) {
            if ($text === '' || ! preg_match_all($pattern, $text, $found)) {
                continue;
            }
            foreach ($found[0] as $raw) {
                $surface = rtrim($raw, '.,;:/');
                // One site however it is written: with or without its scheme, "www." or a final slash.
                $key = mb_strtolower((string) preg_replace('#^(?:https?://)?(?:www\.)?#i', '', $surface));
                if (! str_contains($key, '.')) {
                    continue;
                }
                $addresses[$key] ??= ['occurrences' => 0, 'documents' => [], 'surfaces' => []];
                $addresses[$key]['occurrences']++;
                $addresses[$key]['documents'][(string) $id] = true;
                $addresses[$key]['surfaces'][$surface] = ($addresses[$key]['surfaces'][$surface] ?? 0) + 1;
            }
        }

        uasort($addresses, static fn (array $a, array $b) => count($b['documents']) <=> count($a['documents']));
        $rows = [];

        foreach (array_slice($addresses, 0, $limit, true) as $address) {
            arsort($address['surfaces']);
            $id = 'p' . ($start + count($rows));
            $rows[] = [
                'id' => $id,
                'phrase' => (string) array_key_first($address['surfaces']),
                'morphology' => 'none',
                'digits_flexible' => false,
                'occurrences' => $address['occurrences'],
                'documents' => count($address['documents']),
                'document_ids' => array_keys($address['documents']),
                'variants' => array_values(array_map(static fn (string $surface, int $count) => ['id' => $id . '.v1', 'text' => $surface, 'occurrences' => $count, 'documents' => 0], array_keys(array_slice($address['surfaces'], 0, 1, true)), array_slice($address['surfaces'], 0, 1, true))),
                'lists' => [],
                'contexts' => [],
                'near_misses' => [],
                'kind' => 'web_address',
            ];
        }

        return $rows;
    }

    /**
     * When a plan only changes text, the documents where that text is: a run
     * over the rest would only report them unchanged. Null when a rule
     * (a logo, a date, a line) can touch any document.
     *
     * @param  array<string, mixed>  $plan
     * @param  array<string, string>  $texts
     * @return list<string>|null
     */
    public function affected(array $plan, array $texts): ?array
    {
        $documents = [];

        foreach ($plan['rules'] ?? [] as $rule) {
            if (! ($rule['enabled'] ?? false) || StudioPlan::arabicLocked($plan, $rule)) {
                continue;
            }

            // An Arabic row: the forms that print it, as the engine matches Arabic; with exceptions
            // (statutes, bank labels), only where one of its matches is not inside one.
            if ($rule['type'] === 'rename_entity' && ($rule['language'] ?? 'he') === 'ar') {
                $regex = StudioArabic::phraseRegex((string) $rule['find']);
                $exceptions = array_values(array_filter((array) ($rule['exceptions'] ?? []), 'is_string'));
                foreach ($texts as $id => $text) {
                    if (! StudioArabic::has($text) || preg_match($regex, StudioArabic::fold($text)) !== 1) {
                        continue;
                    }
                    if ($exceptions === [] || self::arabicOutside($text, (string) $rule['find'], $exceptions)) {
                        $documents[(string) $id] = true;
                    }
                }

                continue;
            }

            $finds = match ($rule['type']) {
                'replace_text' => array_map(static fn (array $pair) => ['phrase' => $pair['find'], 'morphology' => $rule['morphology'], 'digits_flexible' => $rule['digits_flexible']], $rule['pairs']),
                'delete_text' => [['phrase' => $rule['find'], 'morphology' => $rule['morphology'], 'digits_flexible' => $rule['digits_flexible']]],
                'rename_entity' => array_map(static fn (string $find) => ['phrase' => $find, 'morphology' => 'he_definite_np', 'digits_flexible' => false], array_merge([$rule['find']], $rule['extra_variants'])),
                default => null,
            };
            if ($finds === null) {
                return null;
            }

            // A form whose every match an exception claims is one the change leaves as it was.
            $exceptions = $rule['type'] === 'rename_entity' ? [] : array_values(array_filter((array) ($rule['exceptions'] ?? []), 'is_string'));
            if ($exceptions !== []) {
                foreach ($finds as $find) {
                    foreach ($this->outsideExceptions($texts, $find, $exceptions, (bool) ($rule['whole_word'] ?? true)) as $id) {
                        $documents[$id] = true;
                    }
                }

                continue;
            }

            foreach ($this->build($texts, $finds) as $candidate) {
                foreach ($candidate['document_ids'] as $id) {
                    $documents[$id] = true;
                }
            }
        }

        return $documents === [] ? null : array_keys($documents);
    }

    /** Whether a form prints an Arabic phrase somewhere none of these exceptions holds it. */
    private static function arabicOutside(string $text, string $find, array $exceptions): bool
    {
        $claimed = [];
        foreach ($exceptions as $exception) {
            foreach (StudioArabic::find($text, $exception) as $match) {
                $claimed[] = [$match['start'], $match['end']];
            }
        }

        foreach (StudioArabic::find($text, $find) as $match) {
            if (! collect($claimed)->contains(static fn (array $span) => $span[0] < $match['end'] && $match['start'] < $span[1])) {
                return true;
            }
        }

        return false;
    }

    /**
     * The forms that print a phrase somewhere no exception claims, matched
     * as the engine matches a rule: an exception claims its text first.
     *
     * @param  array<string, string>  $texts
     * @param  array{phrase: string, morphology: ?string, digits_flexible: ?bool}  $find
     * @param  list<string>  $exceptions
     * @return list<string>
     */
    private function outsideExceptions(array $texts, array $find, array $exceptions, bool $wholeWord): array
    {
        $phrase = (string) $find['phrase'];
        $morphology = ($find['digits_flexible'] ?? false) && StudioPlan::looksLikeNumber($phrase) ? 'digits_flexible' : (string) ($find['morphology'] ?? 'none');
        $regex = $this->analyzer->phraseRegex($phrase, $morphology, $wholeWord);
        $claims = array_map(fn (string $exception) => $this->analyzer->phraseRegex($exception, 'he_prefixes', false), $exceptions);
        $ids = [];

        foreach ($texts as $id => $text) {
            if ($text === '' || ! preg_match_all($regex, $text, $found, PREG_OFFSET_CAPTURE)) {
                continue;
            }
            $claimed = [];
            foreach ($claims as $claim) {
                if (preg_match_all($claim, $text, $hits, PREG_OFFSET_CAPTURE)) {
                    foreach ($hits[0] as [$hit, $at]) {
                        $claimed[] = [$at, $at + strlen($hit)];
                    }
                }
            }
            foreach ($found[0] as [$value, $start]) {
                $end = $start + strlen($value);
                if (! collect($claimed)->contains(static fn (array $span) => $start < $span[1] && $end > $span[0])) {
                    $ids[] = (string) $id;

                    break;
                }
            }
        }

        return $ids;
    }

    /**
     * Every phone and fax number the forms print, one row per number however
     * it is laid out, most widespread first — for "the phone" without saying
     * which.
     *
     * @param  array<string, string>  $texts
     * @return list<array<string, mixed>>
     */
    public function phoneNumbers(array $texts, int $start = 1, int $limit = 8): array
    {
        $numbers = [];
        $pattern = '/(?<![\d*])(?:0\d{1,2}[\s\-\x{2010}-\x{2015}]*\d{3}[\s\-\x{2010}-\x{2015}]*\d{4}|0\d{1,2}[\s\-\x{2010}-\x{2015}]*\d{7}|1[\s\-]*[5789]00[\s\-]*\d{2,3}[\s\-]*\d{2,3}[\s\-]*\d{0,3}|\*\d{3,4}|\d{3,4}\*)(?![\d*])/u';

        foreach ($texts as $id => $text) {
            if ($text === '' || ! preg_match_all($pattern, $text, $found)) {
                continue;
            }
            foreach ($found[0] as $raw) {
                $surface = StudioTextAnalyzer::canonical($raw);
                // "6050*" is how a right-to-left line often extracts "*6050".
                $key = str_contains($surface, '*') ? '*' . preg_replace('/\D/u', '', $surface) : preg_replace('/\D/u', '', $surface);
                $numbers[$key] ??= ['occurrences' => 0, 'documents' => [], 'surfaces' => []];
                $numbers[$key]['occurrences']++;
                $numbers[$key]['documents'][(string) $id] = true;
                $numbers[$key]['surfaces'][$surface] = ($numbers[$key]['surfaces'][$surface] ?? 0) + 1;
            }
        }

        uasort($numbers, static fn (array $a, array $b) => count($b['documents']) <=> count($a['documents']));
        $rows = [];

        foreach (array_slice($numbers, 0, $limit, true) as $key => $number) {
            arsort($number['surfaces']);
            $display = str_starts_with((string) $key, '*') ? (string) $key : (string) array_key_first($number['surfaces']);
            $id = 'p' . ($start + count($rows));
            $rows[] = [
                'id' => $id,
                'phrase' => $display,
                'morphology' => 'none',
                'digits_flexible' => true,
                'occurrences' => $number['occurrences'],
                'documents' => count($number['documents']),
                'document_ids' => array_keys($number['documents']),
                'variants' => array_values(array_map(static fn (string $surface, int $count) => ['id' => $id . '.v1', 'text' => $surface, 'occurrences' => $count, 'documents' => 0], array_keys(array_slice($number['surfaces'], 0, 1, true)), array_slice($number['surfaces'], 0, 1, true))),
                'lists' => [],
                'contexts' => [],
                'near_misses' => [],
                'kind' => 'phone_number',
            ];
        }

        return $rows;
    }

    /** A candidate or one of its variants, by id. */
    public static function find(array $table, string $id): ?array
    {
        foreach ($table as $candidate) {
            if ($candidate['id'] === $id) {
                return $candidate;
            }
            foreach ($candidate['variants'] as $variant) {
                if ($variant['id'] === $id) {
                    return $variant + [
                        'phrase' => $variant['text'],
                        'morphology' => 'none',
                        'digits_flexible' => $candidate['digits_flexible'],
                        'parent' => $candidate['id'],
                    ];
                }
            }
            foreach ($candidate['lists'] ?? [] as $list) {
                if ($list['id'] === $id) {
                    return $list + ['phrase' => $list['text'], 'morphology' => 'none', 'digits_flexible' => false];
                }
            }
        }

        return null;
    }

    /**
     * The table as the compile call reads it: one line per phrase and per
     * wording, then the contexts as data.
     */
    public static function describe(array $table): string
    {
        $lines = [];

        foreach ($table as $candidate) {
            $lines[] = sprintf(
                '%s "%s" (%s%s): %d occurrences in %d documents',
                $candidate['id'],
                $candidate['phrase'],
                $candidate['morphology'],
                $candidate['digits_flexible'] ? ', digits_flexible' : '',
                $candidate['occurrences'],
                $candidate['documents'],
            );
            foreach ($candidate['variants'] as $variant) {
                $lines[] = sprintf('  %s "%s": %d in %d documents', $variant['id'], $variant['text'], $variant['occurrences'], $variant['documents']);
            }
            foreach ($candidate['lists'] ?? [] as $list) {
                $lines[] = sprintf('  %s list "%s": %d in %d documents; without "%s" it reads "%s"', $list['id'], $list['text'], $list['occurrences'], $list['documents'], $list['item'], $list['without']);
            }
            foreach ($candidate['contexts'] as $context) {
                $lines[] = '  <data>' . str_replace(['<', '>'], ['‹', '›'], $context['text']) . '</data>';
            }
            if ($candidate['near_misses'] !== []) {
                $lines[] = '  not found; close: ' . implode(', ', array_map(static fn (array $miss) => sprintf('"%s" (%d)', $miss['text'], $miss['occurrences']), $candidate['near_misses']));
            }
        }

        return $lines === [] ? '(nothing to look up)' : implode("\n", $lines);
    }

    /**
     * @param  array<string, string>  $texts
     * @return array{occurrences: int, document_ids: list<string>, variants: list<array{text: string, occurrences: int, documents: int, document_ids: list<string>}>, contexts: list<array{document_id: string, text: string}>}
     */
    private function search(array $texts, string $phrase, string $morphology): array
    {
        $regex = $this->analyzer->phraseRegex($phrase, $morphology);
        $occurrences = 0;
        $documents = [];
        $variants = [];
        $firstContexts = [];
        $moreContexts = [];
        $lists = [];

        foreach ($texts as $id => $text) {
            if ($text === '' || ! preg_match_all($regex, $text, $found, PREG_OFFSET_CAPTURE)) {
                continue;
            }

            $documents[] = (string) $id;
            foreach ($found[0] as [$match, $offset]) {
                $occurrences++;
                $surface = StudioTextAnalyzer::canonical($match);
                $variants[$surface] ??= ['text' => $surface, 'occurrences' => 0, 'documents' => []];
                $variants[$surface]['occurrences']++;
                $variants[$surface]['documents'][$id] = true;

                $list = self::listAround($text, $offset, $match);
                if ($list !== null) {
                    $lists[$list['text']] ??= $list + ['seen' => 0];
                    $lists[$list['text']]['seen']++;
                }

                $first = ! isset($firstContexts[$surface]);
                if ($first || count($moreContexts) < self::CONTEXTS) {
                    $before = mb_substr(StudioTextAnalyzer::canonical(mb_scrub(substr($text, max(0, $offset - 200), min(200, $offset)))), -40);
                    $after = mb_substr(StudioTextAnalyzer::canonical(mb_scrub(substr($text, $offset + strlen($match), 200))), 0, 40);
                    $context = ['document_id' => (string) $id, 'text' => trim("{$before} ⟦{$surface}⟧ {$after}")];
                    if ($first) {
                        $firstContexts[$surface] = $context;
                    } else {
                        $moreContexts[] = $context;
                    }
                }
            }
        }

        $variants = array_values(array_map(static fn (array $variant) => [
            'text' => $variant['text'],
            'occurrences' => $variant['occurrences'],
            'documents' => count($variant['documents']),
            'document_ids' => array_map('strval', array_keys($variant['documents'])),
        ], $variants));
        usort($variants, static fn (array $a, array $b) => $b['occurrences'] <=> $a['occurrences'] ?: strcmp($a['text'], $b['text']));

        // The examples the plan's model reads: the first of each wording, the
        // most used first, then more of the first ones, three in all. Never
        // whichever three came first: that turned on the order the forms were
        // read in, and so did what the model asked (C11, "סניף" of a bank).
        $contexts = [];
        foreach ($variants as $variant) {
            if (count($contexts) < self::CONTEXTS) {
                $contexts[] = $firstContexts[$variant['text']];
            }
        }
        foreach ($moreContexts as $context) {
            if (count($contexts) < self::CONTEXTS) {
                $contexts[] = $context;
            }
        }

        return [
            'occurrences' => $occurrences,
            'document_ids' => $documents,
            'variants' => array_slice($variants, 0, self::VARIANTS),
            'contexts' => $contexts,
            'lists' => array_values($lists),
        ];
    }

    /**
     * The list a match is an item of, when it is one: "בדואר, ⟦בפקס⟧ או
     * בתיבת" is the list "בדואר, בפקס או", which reads "בדואר או" without
     * it. The item goes with its comma, or with the "או" that joins it. In a
     * list whose items each open with "או" ("או בדואר, או ⟦בפקס⟧, או
     * במסירה"), the item goes with its own "או" and its comma, so no "או או"
     * is left: "או בפקס, או" reads "או".
     *
     * @return array{text: string, item: string, without: string}|null
     */
    private static function listAround(string $text, int $offset, string $match): ?array
    {
        $word = '[\p{L}\p{N}][\p{L}\p{N}"\'׳״.\-]*';
        $before = mb_scrub(substr($text, max(0, $offset - 120), min(120, $offset)));
        $after = mb_scrub(substr($text, $offset + strlen($match), 120));
        $item = StudioTextAnalyzer::canonical($match);

        // Spacing, and a single line break where a printed line wrapped; never a blank line.
        $gap = '(?:[^\S\n]|\n(?![^\S\n]*\n))';

        $comma = preg_match('/(' . $word . ')' . $gap . '*,' . $gap . '*$/u', $before, $previous) === 1;
        $or = preg_match('/(' . $word . ')' . $gap . '+או' . $gap . '+$/u', $before, $previousOr) === 1;
        $nextOr = preg_match('/^' . $gap . '+או' . $gap . '+(' . $word . ')/u', $after, $following) === 1;
        $nextComma = preg_match('/^' . $gap . '*,' . $gap . '*(' . $word . ')/u', $after, $followingComma) === 1;
        // The item's own "או" before it, and the next item's after a comma.
        $ownOr = preg_match('/(?:^|[^\p{L}\p{N}])או' . $gap . '+$/u', $before) === 1;
        $commaOr = preg_match('/(' . $word . ')' . $gap . '*,' . $gap . '*או' . $gap . '+$/u', $before, $previousCommaOr) === 1;
        $nextCommaOr = preg_match('/^' . $gap . '*,' . $gap . '*או' . $gap . '+(' . $word . ')/u', $after, $followingCommaOr) === 1;

        return match (true) {
            // "או בדואר, או ⟦בפקס⟧, או במסירה", "בדואר או ⟦בפקס⟧, או להניח":
            // the item with its own "או" and its comma; the next keeps its "או".
            $ownOr && $nextCommaOr => ['text' => "או {$item}, או", 'item' => $item, 'without' => 'או'],
            // "בדואר, או ⟦בפקס⟧." (the last): with its "או" and the comma before it.
            $commaOr && ! $nextComma && ! $nextOr => ['text' => "{$previousCommaOr[1]}, או {$item}", 'item' => $item, 'without' => $previousCommaOr[1]],
            $comma && $nextOr => ['text' => "{$previous[1]}, {$item} או", 'item' => $item, 'without' => "{$previous[1]} או"],
            $comma && $nextComma => ['text' => "{$previous[1]}, {$item},", 'item' => $item, 'without' => "{$previous[1]},"],
            // "בדואר או ⟦בפקס⟧." (the last), and "בדואר או ⟦בפקס⟧ או להניח" (between two joined
            // by "או"): with the "או" before it, so the one after still joins the rest.
            $or && ! $nextComma => ['text' => "{$previousOr[1]} או {$item}", 'item' => $item, 'without' => $previousOr[1]],
            // The first, before an item that opens with "או": with its comma and that "או".
            ! $comma && ! $or && ! $ownOr && $nextCommaOr => ['text' => "{$item}, או {$followingCommaOr[1]}", 'item' => $item, 'without' => $followingCommaOr[1]],
            ! $comma && ! $or && ! $ownOr && $nextComma => ['text' => "{$item}, {$followingComma[1]}", 'item' => $item, 'without' => $followingComma[1]],
            ! $comma && ! $or && $nextOr => ['text' => "{$item} או {$following[1]}", 'item' => $item, 'without' => $following[1]],
            default => null,
        };
    }

    /**
     * Each list a phrase is an item of, counted in the forms the way the
     * phrase itself is, most widespread first.
     *
     * @param  array<string, string>  $texts
     * @param  list<array{text: string, item: string, without: string, seen: int}>  $lists
     * @return list<array<string, mixed>>
     */
    private function lists(array $texts, array $lists): array
    {
        $rows = [];

        // Only the lists seen most often are counted again across the forms.
        usort($lists, static fn (array $a, array $b) => $b['seen'] <=> $a['seen'] ?: strcmp($a['text'], $b['text']));

        foreach (array_slice($lists, 0, self::LISTS * 2) as $list) {
            unset($list['seen']);
            $regex = $this->analyzer->phraseRegex($list['text'], 'none');
            $occurrences = 0;
            $documents = [];
            foreach ($texts as $id => $text) {
                $count = $text === '' ? 0 : (int) preg_match_all($regex, $text);
                if ($count > 0) {
                    $occurrences += $count;
                    $documents[] = (string) $id;
                }
            }
            if ($occurrences > 0) {
                $rows[] = $list + ['occurrences' => $occurrences, 'documents' => count($documents), 'document_ids' => $documents];
            }
        }

        usort($rows, static fn (array $a, array $b) => $b['documents'] <=> $a['documents'] ?: strcmp($a['text'], $b['text']));

        return array_slice($rows, 0, self::LISTS);
    }

    /** Edit distance in letters. */
    private static function distance(string $a, string $b): int
    {
        $from = preg_split('//u', $a, -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $to = preg_split('//u', $b, -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $previous = range(0, count($to));

        foreach ($from as $i => $letter) {
            $current = [$i + 1];
            foreach ($to as $j => $other) {
                $current[$j + 1] = min($previous[$j + 1] + 1, $current[$j] + 1, $previous[$j] + ($letter === $other ? 0 : 1));
            }
            $previous = $current;
        }

        return $previous[count($to)];
    }

    /**
     * What the forms say that is close to a phrase that was not found: its
     * words on their own, or one written a letter or two differently.
     *
     * @param  array<string, string>  $texts
     * @return list<array{text: string, occurrences: int}>
     */
    private function nearMisses(array $texts, string $phrase): array
    {
        $words = array_values(array_filter(explode(' ', $phrase), static fn (string $word) => mb_strlen($word) >= 2));
        $counts = [];

        if (count($words) > 1) {
            foreach ($words as $word) {
                $regex = $this->analyzer->phraseRegex($word, StudioDsl::defaultMorphology($word));
                $total = 0;
                foreach ($texts as $text) {
                    $total += $text === '' ? 0 : (int) preg_match_all($regex, $text);
                }
                if ($total > 0) {
                    $counts[$word] = $total;
                }
            }
        } else {
            // Close as a person means it, counted in letters, not bytes: a
            // longer word that holds it ("פקסימיליה" for "פקס"); from four
            // letters, the same word with or without a vowel letter or quote
            // mark ("פקס" for "פאקס", "דואל" for "דוא\"ל"); from five, a word
            // a letter away that starts the same (two, from eight). A short
            // Hebrew word a letter from another is another word: "פרס" is
            // no "פקס".
            $target = mb_strtolower($phrase);
            $length = mb_strlen($target);
            $allowed = $length >= 8 ? 2 : ($length >= 5 ? 1 : 0);
            foreach ($texts as $text) {
                foreach (preg_split('/[^\p{L}\p{N}"\'׳״.\-]+/u', $text, -1, PREG_SPLIT_NO_EMPTY) ?: [] as $word) {
                    $surface = self::unquoted($word);
                    $candidate = mb_strtolower($surface);
                    if ($candidate === '' || $candidate === $target) {
                        continue;
                    }
                    if ($length >= 3 && mb_strlen($candidate) > $length && str_contains($candidate, $target)) {
                        $counts[$surface] = ($counts[$surface] ?? 0) + 1;

                        continue;
                    }
                    // The word, then without a prefix or two ("בפקס" is "פקס"), offered bare.
                    for ($cut = 0; $cut <= 2; $cut++) {
                        if ($cut > 0 && (mb_strpos('ובלמהכש', mb_substr($candidate, $cut - 1, 1)) === false || mb_strlen($candidate) - $cut < 2)) {
                            break;
                        }
                        $stem = mb_substr($candidate, $cut);
                        if ($stem === $target) {
                            break;
                        }
                        $near = $allowed > 0 && abs(mb_strlen($stem) - $length) <= $allowed
                            && mb_substr($stem, 0, 1) === mb_substr($target, 0, 1)
                            && self::distance($stem, $target) <= $allowed;
                        if (($length >= 4 && self::respelt($stem, $target)) || $near) {
                            $bare = mb_substr($surface, $cut);
                            $counts[$bare] = ($counts[$bare] ?? 0) + 1;

                            break;
                        }
                    }
                }
            }
        }

        arsort($counts);

        return array_map(static fn (string $text, int $occurrences) => ['text' => $text, 'occurrences' => $occurrences], array_keys(array_slice($counts, 0, 3, true)), array_slice($counts, 0, 3, true));
    }

    /**
     * The same word, spelt with other quote marks, or with or without one
     * vowel letter (א, ו, י): "דוא\"ל" and "דואל", "פאקס" and "פקס".
     */
    private static function respelt(string $a, string $b): bool
    {
        $a = (string) preg_replace('/["\'׳״]/u', '', $a);
        $b = (string) preg_replace('/["\'׳״]/u', '', $b);
        if ($a === $b) {
            return $a !== '';
        }

        [$long, $short] = mb_strlen($a) > mb_strlen($b) ? [$a, $b] : [$b, $a];
        if (mb_strlen($long) !== mb_strlen($short) + 1) {
            return false;
        }
        $letters = preg_split('//u', $long, -1, PREG_SPLIT_NO_EMPTY) ?: [];
        foreach ($letters as $index => $letter) {
            if (in_array($letter, ['א', 'ו', 'י'], true)
                && implode('', array_slice($letters, 0, $index)) . implode('', array_slice($letters, $index + 1)) === $short) {
                return true;
            }
        }

        return false;
    }

    /**
     * A word without the quotes and stops around it, keeping the geresh of
     * "מס׳". A regex: trim() works in bytes, and Hebrew letters share their
     * lead byte with ״ and ׳.
     */
    private static function unquoted(string $word): string
    {
        return (string) preg_replace('/^["\'׳״.\-]+|["״.\-]+$/u', '', $word);
    }
}
