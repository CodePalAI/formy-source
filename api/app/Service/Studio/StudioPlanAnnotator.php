<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Models\Studio\StudioRun;

/**
 * Real numbers for the plan screen: for every rename, each surface form in
 * the selection with its count, its document count and the replacement the
 * morphology gives it; the ambiguous patterns with sample contexts; and how
 * often each exception occurs. For the other rules, how many documents they
 * would touch. Every rule, pair, variant and ambiguous pattern also lists
 * its documents (`document_ids`), so the screen can light them up.
 *
 * Counted from the text the engine extracted at inspection, in the order the
 * engine applies the plan — exceptions claim their text first, then the
 * name, then the ambiguous patterns — so a number on the screen is never
 * double-counted. Display only: none of this is part of the plan hash.
 */
class StudioPlanAnnotator
{
    public function __construct(
        private StudioTextAnalyzer $analyzer,
        private StudioScope $scope,
        private StudioProfile $profile,
        private StudioAssets $assets,
        private DocsEngineClient $engine,
    ) {
    }

    /**
     * @param  array<string, mixed>  $plan
     * @param  array<string, string>|null  $texts  document id => text; read from the run's scope when null
     * @return array<string, mixed>
     */
    public function annotate(StudioRun $run, array $plan, ?array $texts = null): array
    {
        $texts ??= $this->scope->texts($run);
        $samples = (int) config('studio.plan.samples_per_variant', 3);
        $titles = [];
        $plan = $this->withProtected($plan, (int) $run->workspace_id, $texts);
        $plan = $this->withoutUnbackedLogo($plan, (int) $run->workspace_id);
        // Whether an Arabic row can run: the engine writes Arabic from `studio.plan.arabic_write_from`.
        // An engine that did not answer (its version unknown) changes nothing: a plan keeps what it
        // knew. A new plan knew nothing, and reads it as an engine that does not write Arabic: its
        // Arabic rows locked, never sent on a guess. Once the engine answers, a save makes them
        // switchable (off, their Arabic proposed for a check), as for an engine upgraded since; a
        // run started before that leaves them out, as the plan showed.
        $plan['arabic_write'] = $this->engine->writesArabic() ?? (bool) ($plan['arabic_write'] ?? false);

        foreach ($plan['rules'] as $index => $rule) {
            $plan['rules'][$index] = match ($rule['type']) {
                'rename_entity' => ($rule['language'] ?? 'he') === 'ar' ? $this->renameArabic($rule, $texts, $samples) : $this->rename($rule, $texts, $samples),
                'replace_text' => $this->replaceText($rule, $texts),
                'delete_text' => $this->deleteText($rule, $texts),
                'insert_text' => array_merge($rule, self::touching($missing = $this->missing($texts, $rule['skip_if_present'] ?? null)), ['counts' => ['documents' => count($missing)]]),
                'replace_logo' => array_merge($rule, self::touching($this->scope->documents($run)->where('has_old_logo', true)->pluck('id')->map(static fn ($id) => (string) $id)->all())),
                'insert_line' => array_merge($rule, self::touching($this->missing($texts, $rule['skip_if_present'] ?? null))),
                'bump_version_label' => array_merge($rule, self::touching(array_map('strval', array_keys($texts)))),
                default => $rule,
            };
        }

        $documentIds = [];
        array_walk_recursive($plan, function ($value, $key) use (&$documentIds) {
            if ($key === 'document_id' && is_string($value)) {
                $documentIds[$value] = true;
            }
        });

        if ($documentIds !== []) {
            $titles = StudioDocument::query()->whereIn('id', array_keys($documentIds))->pluck('title', 'id')->all();
        }

        foreach ($plan['rules'] as $index => $rule) {
            if ($rule['type'] !== 'rename_entity') {
                continue;
            }
            foreach ($rule['variants'] as $position => $variant) {
                $plan['rules'][$index]['variants'][$position]['samples'] = $this->titled($variant['samples'], $titles);
            }
            foreach ($rule['ambiguous'] as $position => $pattern) {
                $plan['rules'][$index]['ambiguous'][$position]['samples'] = $this->titled($pattern['samples'] ?? [], $titles);
            }
        }

        $plan = $this->withVavReported($plan);
        $plan = StudioPlan::withArabicState($plan);
        $plan['documents'] = count($texts);

        return $plan;
    }

    /**
     * An Arabic row, matched as the engine matches Arabic ({@see StudioArabic}):
     * each spelling the forms print with its proclitics («لمؤسسة …»), how
     * often and in how many forms, the replacement it takes («للتأمين …»),
     * and samples. Counted once, over the forms the change was asked of: a
     * run keeps only the forms it changes, and an Arabic row the engine does
     * not write yet changes none; later annotations refresh the replacements.
     *
     * A spelling is shown as most of its forms print it, and its replacement
     * as the engine writes it there, in their spelling of the words it keeps
     * ({@see StudioArabic::respell()}): «لمكتب الادارة العامة» →
     * «للادارة العامة», never the plan's «للإدارة» beside it. A form whose
     * extraction split a word («مؤ سسة») is shown in the plan's spelling.
     *
     * @param  array<string, mixed>  $rule
     * @param  array<string, string>  $texts
     * @return array<string, mixed>
     */
    private function renameArabic(array $rule, array $texts, int $samples): array
    {
        $replace = (string) $rule['replace'];
        if (isset($rule['counts']['occurrences']) && is_array($rule['variants'] ?? null)) {
            $rule['variants'] = array_map(static fn (array $variant) => array_merge($variant, [
                'replace' => StudioArabic::inflect($variant, StudioArabic::respell($replace, (string) ($variant['text'] ?? ''))),
            ]), $rule['variants']);

            return $rule;
        }

        $variants = [];
        $documents = [];
        $exceptions = [];
        foreach ($texts as $id => $text) {
            $id = (string) $id;
            if ($text === '' || ! StudioArabic::has($text)) {
                continue;
            }
            $kept = [];
            foreach ((array) ($rule['exceptions'] ?? []) as $exception) {
                foreach (StudioArabic::find($text, (string) $exception) as $match) {
                    $kept[] = [$match['start'], $match['end']];
                    $exceptions[$exception] = ($exceptions[$exception] ?? 0) + 1;
                }
            }
            foreach (StudioArabic::find($text, (string) $rule['find']) as $match) {
                if (collect($kept)->contains(static fn (array $span) => $span[0] < $match['end'] && $match['start'] < $span[1])) {
                    continue;
                }
                $key = StudioArabic::inflect($match, (string) $rule['find']);
                $variant = &$variants[$key];
                $variant ??= ['text' => $key, 'count' => 0, 'documents' => [], 'cross_line' => 0, 'samples' => [], 'conj' => $match['conj'], 'prep' => $match['prep'], 'printed' => []];
                $variant['count']++;
                $variant['documents'][$id] = true;
                if (str_contains($match['text'], "\n")) {
                    $variant['cross_line']++;
                }
                $printed = StudioArabic::asPrinted($match['text']);
                if (substr_count($printed, ' ') === substr_count($key, ' ')) {
                    $variant['printed'][$printed] = ($variant['printed'][$printed] ?? 0) + 1;
                }
                if (count($variant['samples']) < $samples && ! isset($variant['sampled'][$id])) {
                    $variant['samples'][] = ['document_id' => $id, 'context' => $this->analyzer->context($text, $match['start'], $match['end'])];
                    $variant['sampled'][$id] = true;
                }
                $documents[$id] = true;
                unset($variant);
            }
        }

        $rows = array_values(array_map(static function (array $variant) use ($rule, $replace) {
            // The spelling most of its forms print, the first of two as common.
            $text = $variant['printed'] === [] ? $variant['text'] : (string) array_search(max($variant['printed']), $variant['printed'], true);

            return [
                'document_ids' => self::capped(array_map('strval', array_keys($variant['documents']))),
                'text' => $text,
                'count' => $variant['count'],
                'documents' => count($variant['documents']),
                'cross_line' => $variant['cross_line'],
                'samples' => $variant['samples'],
                'replace' => StudioArabic::inflect($variant, StudioArabic::respell($replace, $text)),
                'source' => $rule['find'],
                // The proclitics it was found with, which the replacement keeps.
                'conj' => $variant['conj'],
                'prep' => $variant['prep'],
            ];
        }, $variants));
        usort($rows, static fn (array $a, array $b) => $b['count'] <=> $a['count']);

        $rule['variants'] = array_slice($rows, 0, 30);
        $rule['counts'] = ['occurrences' => array_sum(array_column($rows, 'count')), 'documents' => count($documents)];
        $rule['document_ids'] = self::capped(array_map('strval', array_keys($documents)));
        $rule['exception_counts'] = array_values(array_map(static fn (string $exception) => ['phrase' => $exception, 'count' => $exceptions[$exception] ?? 0, 'documents' => null], (array) ($rule['exceptions'] ?? [])));
        $rule['vav_unhandled'] = null;

        return $rule;
    }

    /**
     * Each rename's other spelling of an opening ו (see rename()), under "לא
     * שונה אוטומטית", once however often the plan is annotated.
     *
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    private function withVavReported(array $plan): array
    {
        $parts = [];
        foreach ($plan['rules'] as $rule) {
            $vav = $rule['vav_unhandled'] ?? null;
            if (! is_array($vav) || ! ($rule['enabled'] ?? true)) {
                continue;
            }
            $documents = count($vav['document_ids']);
            $parts[] = [
                'text_he' => StudioHebrew::trans('studio.plan.vav_title', ['phrase' => $vav['example']]),
                'reason_he' => StudioHebrew::trans('studio.plan.vav', ['phrase' => $rule['find'], 'example' => $vav['example'], 'count' => $documents], $documents),
                'alternative_he' => null,
                'document_ids' => $vav['document_ids'],
                'source' => 'vav',
            ];
        }
        // The ones an annotation before said give way to what this one finds.
        $texts = array_column($parts, 'text_he');
        $kept = array_values(array_filter((array) ($plan['unsupported'] ?? []), static fn ($part) => ! (is_array($part)
            && (($part['source'] ?? null) === 'vav' || in_array($part['text_he'] ?? null, $texts, true)))));
        $plan['unsupported'] = [...$kept, ...$parts];

        return $plan;
    }

    /**
     * @param  array<string, mixed>  $rule
     * @param  array<string, string>  $texts
     * @return array<string, mixed>
     */
    /**
     * The statutory phrases a change of a name keeps, as exceptions of each
     * rename and text replacement: the workspace's own, or those derived
     * from the change that the library prints ({@see StudioProtectedNames}).
     * Added at every annotation, so an edit that took one out gets it back.
     *
     * @param  array<string, mixed>  $plan
     * @param  array<string, string>  $texts
     * @return array<string, mixed>
     */
    private function withProtected(array $plan, int $workspaceId, array $texts): array
    {
        $own = $this->profile->protectedPhrases($workspaceId);
        foreach ($plan['rules'] ?? [] as $index => $rule) {
            $pairs = match ($rule['type'] ?? null) {
                'rename_entity' => ($rule['language'] ?? 'he') === 'he' ? [['find' => (string) $rule['find'], 'replace' => (string) $rule['replace']]] : [],
                'replace_text' => (array) ($rule['pairs'] ?? []),
                default => [],
            };
            $protected = $pairs === [] ? [] : StudioProtectedNames::for($pairs, $own, $texts);
            // An Arabic row keeps the statutes and levies named after the name it changes, as the Hebrew does.
            if (($rule['type'] ?? null) === 'rename_entity' && ($rule['language'] ?? 'he') === 'ar') {
                $protected = StudioProtectedNames::arabic((string) ($rule['find'] ?? ''), $texts);
            }
            if ($protected !== []) {
                $plan['rules'][$index]['exceptions'] = array_values(array_unique([...(array) ($rule['exceptions'] ?? []), ...$protected]));
            }
        }

        return $plan;
    }

    /**
     * A logo change the workspace has no new logo for is not offered: said
     * under "לא שונה אוטומטית", with the way to give it one. The engine is
     * never left to put in an emblem of its own.
     *
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    private function withoutUnbackedLogo(array $plan, int $workspaceId): array
    {
        $logo = array_filter((array) ($plan['rules'] ?? []), static fn ($rule) => ($rule['type'] ?? null) === 'replace_logo');
        if ($logo === [] || $this->assets->hasNewLogo($workspaceId)) {
            return $plan;
        }

        $plan['rules'] = array_values(array_diff_key((array) $plan['rules'], $logo));
        $plan['unsupported'] = [...(array) ($plan['unsupported'] ?? []), [
            'text_he' => trans('studio.plan.summary.logo', [], 'he'),
            'reason_he' => trans('studio.plan.logo_missing', [], 'he'),
            'alternative_he' => trans('studio.plan.logo_missing_alternative', [], 'he'),
        ]];

        return $plan;
    }

    private function rename(array $rule, array $texts, int $samples): array
    {
        $byLength = static function (array $terms): array {
            usort($terms, static fn (string $a, string $b) => mb_strlen($b) <=> mb_strlen($a));

            return $terms;
        };

        $exceptions = $byLength($rule['exceptions']);
        $names = $byLength(array_values(array_unique(array_merge([$rule['find']], $rule['extra_variants']))));
        $patterns = $byLength(array_column($rule['ambiguous'], 'pattern'));

        $rows = collect($this->analyzer->concordance($texts, array_merge($exceptions, $names, $patterns), $samples, keepOrder: true))
            ->keyBy('term');

        $variants = [];
        $documents = [];
        foreach ($names as $name) {
            $row = $rows->get(StudioTextAnalyzer::canonical($name));
            if ($row === null) {
                continue;
            }
            foreach ($row['document_ids'] as $id) {
                $documents[$id] = true;
            }
            foreach ($row['variants'] as $variant) {
                $variants[] = ['document_ids' => self::capped($variant['document_ids'])] + $variant + [
                    'replace' => StudioMorphology::inflect(
                        StudioMorphology::prefixOf($variant['text'], $name),
                        $rule['replace'],
                        $rule['morphology'],
                    ),
                    'source' => $name,
                ];
            }
        }
        usort($variants, static fn (array $a, array $b) => $b['count'] <=> $a['count']);

        // A name opening with a consonantal ו, in the spelling the engine
        // does not read it in ("הועדה" for "הוועדה"): out of the counts, and
        // said on the plan, never left silently.
        $rule['vav_unhandled'] = null;
        if (! $this->engine->renamesEitherVav()) {
            $other = array_values(array_filter($variants, static fn (array $variant) => StudioMorphology::otherVav($variant['text'], $variant['source'], $rule['morphology'])));
            if ($other !== []) {
                $variants = array_values(array_filter($variants, static fn (array $variant) => ! StudioMorphology::otherVav($variant['text'], $variant['source'], $rule['morphology'])));
                $documents = [];
                foreach ($variants as $variant) {
                    $documents += array_fill_keys($variant['document_ids'], true);
                }
                $ids = [];
                foreach ($other as $variant) {
                    $ids += array_fill_keys($variant['document_ids'], true);
                }
                $rule['vav_unhandled'] = [
                    'occurrences' => array_sum(array_column($other, 'count')),
                    'document_ids' => self::capped(array_map('strval', array_keys($ids))),
                    'example' => $other[0]['text'],
                ];
            }
        }

        foreach ($rule['ambiguous'] as $position => $pattern) {
            $row = $rows->get(StudioTextAnalyzer::canonical($pattern['pattern']));
            $patternSamples = [];
            foreach ($row['variants'] ?? [] as $variant) {
                array_push($patternSamples, ...$variant['samples']);
            }
            $rule['ambiguous'][$position] = array_merge($pattern, [
                'id' => $rule['id'] . '-a' . ($position + 1),
                'count' => (int) ($row['total'] ?? 0),
                'documents' => (int) ($row['documents'] ?? 0),
                'document_ids' => self::capped($row['document_ids'] ?? []),
                'variants' => array_map(fn (array $variant) => [
                    'text' => $variant['text'],
                    'replace' => StudioMorphology::inflect(
                        StudioMorphology::prefixOf($variant['text'], $pattern['pattern']),
                        $rule['replace'],
                        $pattern['morphology'],
                    ),
                    'count' => $variant['count'],
                    'documents' => $variant['documents'],
                    'document_ids' => self::capped($variant['document_ids']),
                ], array_slice($row['variants'] ?? [], 0, 8)),
                'samples' => array_slice($patternSamples, 0, 5),
            ]);
        }

        $rule['exception_counts'] = array_values(array_map(fn (string $exception) => [
            'phrase' => $exception,
            'count' => (int) ($rows->get(StudioTextAnalyzer::canonical($exception))['total'] ?? 0),
            'documents' => (int) ($rows->get(StudioTextAnalyzer::canonical($exception))['documents'] ?? 0),
        ], $rule['exceptions']));

        $rule['variants'] = array_slice($variants, 0, 30);
        $rule['counts'] = [
            'occurrences' => array_sum(array_column($variants, 'count')),
            'documents' => count($documents),
        ];
        $rule['document_ids'] = self::capped(array_map('strval', array_keys($documents)));

        return $rule;
    }

    /**
     * Each pair's matches in the selection, as the engine will match them:
     * how often, in how many documents, and every surface form with the text
     * it becomes (a kept prefix in front of the replacement). An exception
     * claims its text first.
     *
     * @param  array<string, mixed>  $rule
     * @param  array<string, string>  $texts
     * @return array<string, mixed>
     */
    private function replaceText(array $rule, array $texts): array
    {
        $documents = [];
        $occurrences = 0;

        foreach ($rule['pairs'] as $position => $pair) {
            $found = $this->find($pair['find'], $rule, $texts);
            $variants = [];

            // A head opening with a consonantal ו is written single or doubled
            // ("לועדה", "לוועדה"); the replacement keeps the occurrence's way.
            $vav = in_array($rule['morphology'], ['he_prefixes', StudioMorphology::DEFINITE], true)
                && StudioMorphology::vavDoubled($pair['find'], $rule['morphology']) !== null;

            foreach ($found['matches'] as $documentId => $matches) {
                $documents[$documentId] = true;
                foreach ($matches as $match) {
                    $key = $match['text'];
                    $prefix = $rule['morphology'] === StudioMorphology::DEFINITE ? StudioMorphology::prefixOf($match['text'], $pair['find']) : $match['prefix'];
                    $replace = $vav
                        ? StudioMorphology::withVav($pair['replace'], str_starts_with(mb_substr(explode(' ', $match['text'])[0], mb_strlen($prefix)), 'וו'), $rule['morphology'])
                        : $pair['replace'];
                    $variants[$key] ??= [
                        'text' => $match['text'],
                        // What the engine writes: the prefix kept in front, or — for a
                        // definite name — inflected after it, as a rename is.
                        'replacement' => match ($rule['morphology']) {
                            'he_prefixes' => $prefix . $replace,
                            StudioMorphology::DEFINITE => StudioMorphology::inflect($prefix, $replace),
                            default => $pair['replace'],
                        },
                        'occurrences' => 0,
                        'documents' => [],
                    ];
                    $variants[$key]['occurrences']++;
                    $variants[$key]['documents'][$documentId] = true;
                }
            }

            $variants = array_values(array_map(static fn (array $variant) => [
                'documents' => count($variant['documents']),
                'document_ids' => self::capped(array_map('strval', array_keys($variant['documents']))),
            ] + $variant, $variants));
            usort($variants, static fn (array $a, array $b) => $b['occurrences'] <=> $a['occurrences']);

            $rule['pairs'][$position] = $pair + [
                'counts' => ['occurrences' => $found['occurrences'], 'documents' => count($found['matches'])],
                'document_ids' => self::capped(array_map('strval', array_keys($found['matches']))),
                'variants' => array_slice($variants, 0, 12),
            ];
            $occurrences += $found['occurrences'];
        }

        $rule['counts'] = ['occurrences' => $occurrences, 'documents' => count($documents)];
        $rule['document_ids'] = self::capped(array_map('strval', array_keys($documents)));

        return $rule;
    }

    /**
     * Where a phrase would go, and one line before and after, as the person
     * will see it on the plan.
     *
     * @param  array<string, mixed>  $rule
     * @param  array<string, string>  $texts
     * @return array<string, mixed>
     */
    private function deleteText(array $rule, array $texts): array
    {
        $found = $this->find($rule['find'], $rule, $texts);
        $rule['counts'] = ['occurrences' => $found['occurrences'], 'documents' => count($found['matches'])];
        $rule['document_ids'] = self::capped(array_map('strval', array_keys($found['matches'])));
        $rule['sample'] = null;

        foreach ($found['matches'] as $documentId => $matches) {
            $text = $texts[$documentId];
            $match = $matches[0];
            $newline = strrpos(substr($text, 0, $match['start']), "\n");
            $lineStart = $newline === false ? 0 : $newline + 1;
            $lineEnd = strpos($text, "\n", $match['end']);
            $lineEnd = $lineEnd === false ? strlen($text) : $lineEnd;

            $before = StudioTextAnalyzer::canonical(mb_scrub(substr($text, $lineStart, $lineEnd - $lineStart)));
            $after = $rule['scope'] === 'line'
                ? ''
                : StudioTextAnalyzer::canonical(mb_scrub(substr($text, $lineStart, $match['start'] - $lineStart)) . ' ' . mb_scrub(substr($text, $match['end'], $lineEnd - $match['end'])));
            $rule['sample'] = ['before' => mb_substr($before, 0, 160), 'after' => mb_substr($after, 0, 160)];

            break;
        }

        return $rule;
    }

    /**
     * Matches of one phrase under a rule's matching options, exceptions
     * claimed first.
     *
     * @param  array<string, mixed>  $rule
     * @param  array<string, string>  $texts
     * @return array{occurrences: int, matches: array<string, list<array{start: int, end: int, text: string, prefix: string}>>}
     */
    private function find(string $phrase, array $rule, array $texts): array
    {
        $morphology = $rule['digits_flexible'] && StudioPlan::looksLikeNumber($phrase) ? 'digits_flexible' : $rule['morphology'];
        $regex = $this->analyzer->phraseRegex($phrase, $morphology, $rule['whole_word']);
        $exceptions = array_map(fn (string $exception) => $this->analyzer->phraseRegex($exception, 'he_prefixes', false), $rule['exceptions']);
        $out = [];
        $occurrences = 0;

        foreach ($texts as $documentId => $text) {
            if ($text === '' || ! preg_match_all($regex, $text, $found, PREG_SET_ORDER | PREG_OFFSET_CAPTURE)) {
                continue;
            }

            $claimed = [];
            foreach ($exceptions as $exception) {
                if (preg_match_all($exception, $text, $hits, PREG_OFFSET_CAPTURE)) {
                    foreach ($hits[0] as [$hit, $offset]) {
                        $claimed[] = [$offset, $offset + strlen($hit)];
                    }
                }
            }

            foreach ($found as $match) {
                [$value, $start] = $match[0];
                $end = $start + strlen($value);
                foreach ($claimed as [$from, $to]) {
                    if ($start < $to && $end > $from) {
                        continue 2;
                    }
                }
                $out[(string) $documentId][] = [
                    'start' => $start,
                    'end' => $end,
                    'text' => StudioTextAnalyzer::canonical($value),
                    'prefix' => (string) ($match['prefix'][0] ?? ''),
                ];
                $occurrences++;
            }
        }

        return ['occurrences' => $occurrences, 'matches' => $out];
    }

    /**
     * Documents that do not already contain the line's marker word.
     *
     * @param  array<string, string>  $texts
     * @return list<string>
     */
    private function missing(array $texts, ?string $marker): array
    {
        if ($marker === null || $marker === '') {
            return array_map('strval', array_keys($texts));
        }

        $regex = $this->analyzer->termRegex($marker);

        return array_map('strval', array_keys(array_filter($texts, static fn (string $text) => preg_match($regex, $text) !== 1)));
    }

    /**
     * A rule's document count and the documents themselves, for the screen
     * that lights up the forms a rule would change.
     *
     * @param  list<string>  $ids
     * @return array{documents: int, document_ids: list<string>}
     */
    private static function touching(array $ids): array
    {
        return ['documents' => count($ids), 'document_ids' => self::capped($ids)];
    }

    /**
     * @param  list<string>  $ids
     * @return list<string>
     */
    private static function capped(array $ids): array
    {
        return array_values(array_slice($ids, 0, (int) config('studio.runs.max_documents', 2000)));
    }

    /**
     * @param  list<array{document_id: string, context: string}>  $samples
     * @param  array<string, string>  $titles
     * @return list<array{document_id: string, title: ?string, context: string}>
     */
    private function titled(array $samples, array $titles): array
    {
        return array_values(array_map(static fn (array $sample) => [
            'document_id' => $sample['document_id'],
            'title' => $titles[$sample['document_id']] ?? null,
            'context' => $sample['context'],
        ], array_filter($samples, static fn ($sample) => is_array($sample) && isset($sample['document_id'], $sample['context']))));
    }
}
