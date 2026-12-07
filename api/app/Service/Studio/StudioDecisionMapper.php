<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunOccurrence;
use Illuminate\Contracts\Cache\Lock;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Turns the engine's matches for one document into the `decisions` map of
 * `/v1/apply`, using what was reviewed before the run.
 *
 * Each engine match is paired with the occurrence row indexed at plan time
 * by its surface form and position (the nth "המוסד" in the document), with
 * the surrounding words as a cross-check. A paired row contributes the
 * person's decision, else its suggestion. A match nobody reviewed — the
 * index and the engine read the file slightly differently — is classified on
 * the spot, under the same policy, so nothing is decided by default that a
 * reviewed row would not have been.
 */
class StudioDecisionMapper
{
    private const RENAME_KINDS = ['name', 'variant', 'ambiguous'];

    /** Seconds kept for a model call (about 30) and the engine's apply after it (60). */
    private const RESERVE_SECONDS = 90;

    public function __construct(private StudioOccurrences $occurrences)
    {
    }

    /**
     * @param  list<array<string, mixed>>  $matches  `/v1/match` matches
     * @return array{decisions: array<string, string>, records: list<array<string, mixed>>, legal_kept: int, undecided_kept: int}
     */
    public function decide(StudioRun $run, string $documentId, array $plan, array $matches, ?float $deadline = null): array
    {
        $rows = StudioRunOccurrence::query()
            ->where('run_id', $run->id)
            ->where('document_id', $documentId)
            ->orderBy('ordinal')
            ->get()
            ->groupBy(fn (StudioRunOccurrence $row) => $row->rule_id . '|' . $row->variant);

        $used = [];
        $ordinals = [];
        $decisions = [];
        $records = [];
        $unreviewed = [];

        foreach ($matches as $match) {
            $kind = (string) ($match['kind'] ?? '');
            $id = (string) ($match['occurrence_id'] ?? $match['id'] ?? '');
            $ruleId = (string) ($match['rule_id'] ?? '');
            $rule = StudioPlan::rule($plan, $ruleId);

            // Only a rename has reviewed occurrences and a legal policy; a
            // generic replacement is applied as counted.
            if ($id === '' || $rule === null || ($rule['type'] ?? null) !== 'rename_entity' || ! in_array($kind, self::RENAME_KINDS, true)) {
                continue;
            }

            $variant = StudioTextAnalyzer::canonical((string) ($match['text'] ?? $match['variant'] ?? ''));
            $key = $ruleId . '|' . $variant;
            $ordinals[$key] = ($ordinals[$key] ?? 0) + 1;
            $context = $this->context($match);

            $row = $this->pair($rows->get($key, collect()), $ordinals[$key], $context, $used);

            // Indexed but not classified yet (the run was started while the
            // review was still going): judged here like an occurrence the
            // index never saw, so it is never applied or kept without a word.
            if ($row !== null && $row->effectiveDecision() === null && $row->suggestion === null) {
                $used[$row->id] = true;
                $unreviewed[] = ['match' => $match, 'rule' => $rule, 'context' => $context, 'variant' => $variant];

                continue;
            }

            if ($row !== null) {
                $used[$row->id] = true;
                $decision = $row->effectiveDecision();
                $needsReview = $row->decision === null && (bool) ($row->suggestion['needs_review'] ?? false);

                if ($decision !== null) {
                    $decisions[$id] = $decision;
                }

                $records[] = $this->record($match, $row->suggestion ?? [], $decision, $needsReview, $row->decision !== null ? 'user' : ($row->suggestion['source'] ?? 'ai'), $row->id);

                continue;
            }

            // The name in ordinary text needs no judgment; the engine replaces
            // it unless told otherwise. Everything else waits for a decision,
            // including a form the engine itself changes only on one: the
            // name without its article, or after a bare מ־.
            $legalHint = in_array('legal_context', (array) ($match['hints'] ?? []), true)
                || StudioLegalSignals::detect(self::sentenceOf($context));
            if ($kind !== 'ambiguous' && ! $legalHint && ! ($match['needs_decision'] ?? false)) {
                continue;
            }

            $unreviewed[] = ['match' => $match, 'rule' => $rule, 'context' => $context, 'variant' => $variant];
        }

        foreach ($this->classifyUnreviewed($run, $unreviewed, $deadline) as [$match, $suggestion]) {
            $id = (string) ($match['occurrence_id'] ?? $match['id']);
            $decisions[$id] = $suggestion['decision'];
            $records[] = $this->record($match, $suggestion, $suggestion['decision'], (bool) $suggestion['needs_review'], $suggestion['source'], null);
        }

        $legalKept = 0;
        $undecidedKept = 0;
        foreach ($records as $record) {
            if (! $record['needs_review'] || $record['decision'] !== 'keep') {
                continue;
            }
            if ($record['context_class'] === StudioRunOccurrence::LEGAL_INSTRUMENT) {
                $legalKept++;
            } else {
                $undecidedKept++;
            }
        }

        return ['decisions' => $decisions, 'records' => $records, 'legal_kept' => $legalKept, 'undecided_kept' => $undecidedKept];
    }

    /**
     * @param  Collection<int, StudioRunOccurrence>  $candidates
     * @param  array{before: string, after: string}  $context
     * @param  array<string, true>  $used
     */
    private function pair(Collection $candidates, int $ordinal, array $context, array $used): ?StudioRunOccurrence
    {
        $free = $candidates->reject(fn (StudioRunOccurrence $row) => isset($used[$row->id]));

        if ($free->isEmpty()) {
            return null;
        }

        $same = $free->firstWhere('ordinal', $ordinal);
        if ($same !== null && ($this->similarity($same, $context) >= 0.5 || $context['before'] . $context['after'] === '')) {
            return $same;
        }

        $best = $free->sortByDesc(fn (StudioRunOccurrence $row) => $this->similarity($row, $context))->first();

        return $best !== null && $this->similarity($best, $context) >= 0.6 ? $best : null;
    }

    /**
     * How well the words around an engine match line up with the words
     * around an indexed row: the engine's `before` read backwards from the
     * match against the row's, its `after` read forwards, as a share of the
     * engine's words. Aligned rather than a bag of words, because the
     * engine stops a context at a table cell while the index reads on into
     * the neighbouring sentence — "הצהרת עובד" aligns with the end of a
     * longer `before`, and the sentence next door does not.
     *
     * @param  array{before: string, after: string}  $context
     */
    private function similarity(StudioRunOccurrence $row, array $context): float
    {
        $words = static fn (string $text) => array_values(array_filter(array_map(
            static fn (string $word) => (string) preg_replace('/[^\p{L}\p{N}]+/u', '', $word),
            preg_split('/\s+/u', $text) ?: [],
        ), 'strlen'));

        $engineBefore = array_reverse($words($context['before']));
        $engineAfter = $words($context['after']);
        $total = count($engineBefore) + count($engineAfter);

        if ($total === 0) {
            return 0.0;
        }

        $aligned = static function (array $engine, array $row): int {
            $count = 0;
            foreach ($engine as $index => $word) {
                if (($row[$index] ?? null) !== $word) {
                    break;
                }
                $count++;
            }

            return $count;
        };

        return ($aligned($engineBefore, array_reverse($words((string) $row->before)))
            + $aligned($engineAfter, $words((string) $row->after))) / $total;
    }

    /**
     * @param  list<array{match: array, rule: array, context: array, variant: string}>  $unreviewed
     * @return list<array{0: array, 1: array<string, mixed>}>
     */
    private function classifyUnreviewed(StudioRun $run, array $unreviewed, ?float $deadline = null): array
    {
        if ($unreviewed === []) {
            return [];
        }

        $out = [];
        $slot = $this->slot($deadline);

        try {
            foreach (collect($unreviewed)->groupBy(fn (array $entry) => $entry['rule']['id']) as $entries) {
                $rule = $entries->first()['rule'];

                foreach ($entries->chunk((int) config('studio.disambiguation.batch_size', 50)) as $chunk) {
                    $rows = $chunk->map(function (array $entry) {
                        $match = $entry['match'];

                        $row = new StudioRunOccurrence([
                            'rule_id' => $entry['rule']['id'],
                            'kind' => $match['kind'] === 'ambiguous' ? StudioRunOccurrence::KIND_AMBIGUOUS : StudioRunOccurrence::KIND_NAME,
                            'pattern' => (string) ($match['pattern'] ?? ($match['kind'] === 'ambiguous' ? self::patternOf($entry['rule'], $entry['variant']) : $entry['rule']['find'])),
                            'variant' => $entry['variant'],
                            'before' => $entry['context']['before'],
                            'match' => $entry['variant'],
                            'after' => $entry['context']['after'],
                        ]);
                        $row->id = (string) ($match['occurrence_id'] ?? $match['id']);

                        return $row;
                    })->values();

                    // No slot within the wait: no model, so the policy keeps and flags.
                    $answer = [];
                    if ($slot !== null && ! $this->late($deadline)) {
                        try {
                            $answer = $this->occurrences->ask($rule, $rows)['decisions'];
                        } catch (Throwable $exception) {
                            Log::warning('Studio per-document disambiguation failed', ['run_id' => $run->id, 'error' => $exception->getMessage()]);
                        }
                    }

                    foreach ($rows as $index => $row) {
                        $out[] = [$chunk->values()[$index]['match'], $this->occurrences->suggest($rule, $row, $answer[$row->id] ?? null)];
                    }
                }
            }
        } finally {
            $slot?->release();
        }

        return $out;
    }

    /**
     * The rule's ambiguous pattern a matched form belongs to ("ממוסד",
     * "למוסד" → "המוסד"), so its prefix can be read against the pattern.
     */
    private static function patternOf(array $rule, string $surface): string
    {
        $firstWord = explode(' ', StudioTextAnalyzer::canonical($surface))[0];
        $patterns = array_column((array) ($rule['ambiguous'] ?? []), 'pattern');
        usort($patterns, static fn (string $a, string $b) => mb_strlen($b) <=> mb_strlen($a));

        foreach ($patterns as $pattern) {
            [, $head] = StudioMorphology::splitArticle($pattern);
            $headWord = explode(' ', $head)[0];
            if ($headWord !== '' && str_ends_with($firstWord, $headWord) && mb_strlen($firstWord) - mb_strlen($headWord) <= 3) {
                return $pattern;
            }
        }

        return $surface;
    }

    /**
     * The sentence around the match, from the engine's up-to-twelve words
     * each side — the same unit the index judged legal language by.
     *
     * @param  array{before: string, after: string}  $context
     */
    private static function sentenceOf(array $context): string
    {
        $before = preg_split('/[.!?;]\s/u', $context['before']) ?: [''];
        $after = preg_split('/[.!?;](\s|$)/u', $context['after'], 2) ?: [''];

        return trim((string) end($before) . ' ' . (string) $after[0]);
    }

    /**
     * @return array{before: string, after: string}
     */
    private function context(array $match): array
    {
        $context = $match['context'] ?? null;

        if (is_array($context)) {
            return [
                'before' => StudioTextAnalyzer::canonical((string) ($context['before'] ?? '')),
                'after' => StudioTextAnalyzer::canonical((string) ($context['after'] ?? '')),
            ];
        }

        return ['before' => '', 'after' => is_string($context) ? StudioTextAnalyzer::canonical($context) : ''];
    }

    /**
     * @return array<string, mixed>
     */
    private function record(array $match, array $suggestion, ?string $decision, bool $needsReview, string $source, ?string $rowId): array
    {
        $context = $this->context($match);

        return [
            'occurrence_id' => (string) ($match['occurrence_id'] ?? $match['id'] ?? ''),
            'review_id' => $rowId,
            'rule_id' => (string) ($match['rule_id'] ?? ''),
            'kind' => (string) ($match['kind'] ?? ''),
            'page' => isset($match['page']) ? (int) $match['page'] : null,
            'before' => Str::limit($context['before'], 300, ''),
            'match' => StudioTextAnalyzer::canonical((string) ($match['text'] ?? $match['variant'] ?? '')),
            'after' => Str::limit($context['after'], 300, ''),
            'replacement' => is_string($match['replacement'] ?? null) ? $match['replacement'] : ($suggestion['replacement'] ?? null),
            'decision' => $decision,
            'context_class' => $suggestion['context_class'] ?? null,
            'confidence' => $suggestion['confidence'] ?? null,
            'reason_he' => $suggestion['reason_he'] ?? null,
            'needs_review' => $needsReview,
            'source' => $source,
        ];
    }

    /**
     * One of the few places for a model call made while a document is
     * applied, shared by every run, so a library-wide run started before its
     * review finished cannot ask hundreds of questions at once. Null when none
     * frees up within the wait.
     */
    private function slot(?float $deadline = null): ?Lock
    {
        // Too little of the job left to wait, ask and still apply: keep and flag.
        if ($this->late($deadline)) {
            return null;
        }

        $slots = max(1, (int) config('studio.disambiguation.apply_concurrency', 6));
        $wait = (float) max(0, (int) config('studio.disambiguation.apply_wait_seconds', 60));
        if ($deadline !== null) {
            $wait = min($wait, $deadline - StudioItemProcessor::clock() - self::RESERVE_SECONDS);
        }
        $until = microtime(true) + max(0.0, $wait);

        do {
            for ($index = 0; $index < $slots; $index++) {
                $lock = Cache::lock("studio:classify:apply-slot:{$index}", 300);
                if ($lock->get()) {
                    return $lock;
                }
            }
            usleep(250_000);
        } while (microtime(true) < $until);

        return null;
    }

    /**
     * True when a model call now could leave the engine's apply too little
     * of the job: the call's own time and the apply's minute are kept.
     */
    private function late(?float $deadline): bool
    {
        return $deadline !== null && $deadline - StudioItemProcessor::clock() < self::RESERVE_SECONDS;
    }
}
