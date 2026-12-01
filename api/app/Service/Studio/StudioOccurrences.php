<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunOccurrence;
use App\Service\AI\Prompts\Studio\DisambiguateOccurrencesPrompt;
use App\Service\OpenAi\ConcurrentRequests;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * The occurrences of a run that need judgment, their suggestions, and the
 * decisions people make on them.
 *
 * Built from the text the engine extracted at inspection, in the engine's
 * order of precedence: the rule's exceptions and the statutory titles first
 * (listed, protected, never changed), then the name itself — kept only where
 * the sentence reads like a legal instrument — then the ambiguous short
 * references. The model classifies them fifty at a time, several batches in
 * parallel; this class turns its answer into a suggestion under the plan's
 * policy:
 *
 *   law_citation      always kept, and the row is protected
 *   other_entity      kept
 *   legal_instrument  per the rule's `legal_contexts`: keep, replace, or
 *                     review (kept and flagged until a person decides)
 *   brand_reference   replaced; an ambiguous one below the confidence floor
 *                     is kept and flagged instead
 */
class StudioOccurrences
{
    private const CONCURRENCY = 6;

    private const INSERT_CHUNK = 500;

    public function __construct(
        private StudioTextAnalyzer $analyzer,
        private StudioCompleterFactory $completers,
    ) {
    }

    /**
     * Replace the run's occurrence rows with a fresh index of the selection.
     *
     * A row that is still there after a re-index — same document, rule,
     * kind, surface form and position — keeps its id, the model's suggestion
     * and the person's decision, so editing a plan's exceptions or patterns
     * neither loses the review done so far nor asks the model again.
     *
     * @param  array<string, string>  $texts  document id => text
     */
    public function build(StudioRun $run, array $plan, array $texts): int
    {
        $rows = [];
        $now = now();
        $words = (int) config('studio.disambiguation.context_words', 12);
        $previous = StudioRunOccurrence::query()
            ->where('run_id', $run->id)
            ->get(['id', 'document_id', 'rule_id', 'kind', 'variant', 'ordinal', 'context_class', 'suggestion', 'decision', 'protected', 'needs_review'])
            ->keyBy(fn (StudioRunOccurrence $row) => self::rowKey($row->document_id, $row->rule_id, $row->kind, $row->variant, $row->ordinal));

        foreach (StudioPlan::renameRules($plan, enabledOnly: false) as $rule) {
            if (($rule['language'] ?? 'he') !== 'he') {
                continue;
            }

            // The rule's exceptions hold the statutory phrases it keeps (StudioPlanAnnotator).
            $exceptions = $this->byLength(array_values(array_unique($rule['exceptions'])));
            $names = $this->byLength(array_values(array_unique(array_merge([$rule['find']], $rule['extra_variants']))));
            // A short reference left off is not reviewed or classified.
            $patterns = $this->byLength(array_column(array_filter($rule['ambiguous'], static fn (array $pattern) => ($pattern['decision'] ?? 'ai') !== 'keep'), 'pattern'));

            foreach ($texts as $documentId => $text) {
                if ($text === '') {
                    continue;
                }

                $claimed = [];
                $ordinals = [];
                $passes = [
                    [StudioRunOccurrence::KIND_EXCEPTION, $exceptions],
                    [StudioRunOccurrence::KIND_NAME, $names],
                    [StudioRunOccurrence::KIND_AMBIGUOUS, $patterns],
                ];

                foreach ($passes as [$kind, $terms]) {
                    foreach ($terms as $term) {
                        foreach ($this->analyzer->matches($text, $term) as $match) {
                            if ($this->overlaps($claimed, $match['start'], $match['end'])) {
                                continue;
                            }
                            $claimed[] = [$match['start'], $match['end']];

                            $context = $this->analyzer->contextWords($text, $match['start'], $match['end'], $words);
                            $variant = $context['match'];
                            $ordinals[$variant] = ($ordinals[$variant] ?? 0) + 1;

                            // The name in ordinary text is simply renamed; only
                            // the name inside a sentence of legal language is
                            // worth a look.
                            if ($kind === StudioRunOccurrence::KIND_NAME
                                && ! StudioLegalSignals::detect($this->analyzer->sentence($text, $match['start'], $match['end']))) {
                                continue;
                            }

                            $rowKind = $kind === StudioRunOccurrence::KIND_NAME && $term !== $rule['find']
                                ? StudioRunOccurrence::KIND_VARIANT
                                : $kind;
                            $protected = $kind === StudioRunOccurrence::KIND_EXCEPTION;
                            $class = $protected ? $this->exceptionClass($term) : null;

                            $kept = $protected ? null : $previous->get(self::rowKey((string) $documentId, $rule['id'], $rowKind, Str::limit($variant, 195, ''), $ordinals[$variant]));

                            $rows[] = [
                                'id' => $kept?->id ?? (string) Str::orderedUuid(),
                                'run_id' => $run->id,
                                'document_id' => (string) $documentId,
                                'rule_id' => $rule['id'],
                                'kind' => $rowKind,
                                'pattern' => Str::limit($term, 195, ''),
                                'variant' => Str::limit($variant, 195, ''),
                                'ordinal' => $ordinals[$variant],
                                'page' => $context['page'],
                                'before' => Str::limit($context['before'], 590, ''),
                                'match' => Str::limit($variant, 295, ''),
                                'after' => Str::limit($context['after'], 590, ''),
                                'context_class' => $kept?->context_class ?? $class,
                                'suggestion' => $protected
                                    ? json_encode($this->protectedSuggestion($class), JSON_UNESCAPED_UNICODE)
                                    : ($kept?->suggestion !== null ? json_encode($kept->suggestion, JSON_UNESCAPED_UNICODE) : null),
                                'decision' => $kept?->decision,
                                'protected' => $protected || (bool) $kept?->protected,
                                'needs_review' => (bool) $kept?->needs_review,
                                'created_at' => $now,
                            ];
                        }
                    }
                }
            }
        }

        DB::transaction(function () use ($run, $rows) {
            StudioRunOccurrence::query()->where('run_id', $run->id)->delete();

            foreach (array_chunk($rows, self::INSERT_CHUNK) as $chunk) {
                StudioRunOccurrence::query()->insert($chunk);
            }
        });

        return count($rows);
    }

    /**
     * Ask the model about every unclassified occurrence, fifty at a time —
     * or about the first `$maxBatches` batches of them, leaving the rest
     * (counted in `remaining`) for the next call.
     *
     * @return array{batches: int, classified: int, failed: int, remaining: int, trace: list<array<string, mixed>>}
     */
    public function classify(StudioRun $run, array $plan, ?int $maxBatches = null): array
    {
        $pending = StudioRunOccurrence::query()
            ->where('run_id', $run->id)
            ->where('protected', false)
            ->whereNull('suggestion')
            ->orderBy('document_id')
            ->orderBy('ordinal')
            ->get();

        $tasks = [];
        $batches = [];

        foreach ($pending->groupBy('rule_id') as $ruleId => $occurrences) {
            $rule = StudioPlan::rule($plan, (string) $ruleId);
            if ($rule === null) {
                continue;
            }

            foreach ($occurrences->chunk((int) config('studio.disambiguation.batch_size', 50)) as $chunk) {
                $key = count($batches);
                $batches[$key] = ['rule' => $rule, 'rows' => $chunk->values()];
                $tasks[$key] = fn () => $this->ask($rule, $chunk->values());
            }
        }

        $remaining = 0;
        if ($maxBatches !== null && count($batches) > max(1, $maxBatches)) {
            $remaining = count($batches) - max(1, $maxBatches);
            $batches = array_slice($batches, 0, max(1, $maxBatches), true);
            $tasks = array_slice($tasks, 0, max(1, $maxBatches), true);
        }

        $results = $tasks === [] ? [] : ConcurrentRequests::run($tasks, null, self::CONCURRENCY);
        $classified = 0;
        $failed = 0;
        $trace = [];

        foreach ($batches as $key => $batch) {
            // Each task settles as {value, error}.
            $error = $results[$key]['error'] ?? null;
            $result = $results[$key]['value'] ?? null;

            if ($error !== null || ! is_array($result)) {
                $message = $error instanceof Throwable ? $error->getMessage() : 'no result';
                Log::warning('Studio disambiguation batch failed', ['run_id' => $run->id, 'error' => $message]);
                $failed += count($batch['rows']);
                $this->store($batch['rule'], $batch['rows'], []);
                $trace[] = ['rule_id' => $batch['rule']['id'], 'occurrences' => count($batch['rows']), 'error' => $message];

                continue;
            }

            $classified += $this->store($batch['rule'], $batch['rows'], $result['decisions']);
            $trace[] = $result['trace'];
        }

        return ['batches' => count($batches), 'classified' => $classified, 'failed' => $failed, 'remaining' => $remaining, 'trace' => $trace];
    }

    /**
     * Recompute every suggestion from the model's stored answer under the
     * plan's current policy — after a person answers the legal question,
     * without asking the model again.
     */
    public function repolicy(StudioRun $run, array $plan): void
    {
        StudioRunOccurrence::query()
            ->where('run_id', $run->id)
            ->where('protected', false)
            ->whereNotNull('suggestion')
            ->chunkById(500, function (Collection $rows) use ($plan) {
                foreach ($rows as $row) {
                    $rule = StudioPlan::rule($plan, $row->rule_id);
                    if ($rule === null) {
                        continue;
                    }

                    $model = $row->suggestion['model'] ?? null;
                    $suggestion = $this->suggest($rule, $row, is_array($model) ? $model : null);
                    $row->forceFill([
                        'suggestion' => $suggestion,
                        'context_class' => $suggestion['context_class'],
                        'protected' => $suggestion['protected'],
                        'needs_review' => $suggestion['needs_review'],
                    ])->save();
                }
            });
    }

    /**
     * Turn one model answer into the suggestion the plan's policy allows.
     *
     * @param  array{decision: string, context_class: string, confidence: float, reason_he: string}|null  $model
     * @return array<string, mixed>
     */
    public function suggest(array $rule, StudioRunOccurrence $row, ?array $model): array
    {
        $policy = $rule['legal_contexts'] ?? 'review';
        $minimum = (float) config('studio.disambiguation.min_confidence', 0.6);
        $class = $model['context_class'] ?? null;
        $confidence = isset($model['confidence']) ? max(0.0, min(1.0, (float) $model['confidence'])) : null;
        $ambiguous = $row->kind === StudioRunOccurrence::KIND_AMBIGUOUS;

        if ($class === null && StudioLegalSignals::citesLaw((string) $row->before)) {
            $class = StudioRunOccurrence::LAW_CITATION;
        }

        [$decision, $needsReview, $reason] = match (true) {
            $class === StudioRunOccurrence::LAW_CITATION => ['keep', false, trans('studio.decision.law_citation', [], 'he')],
            $class === StudioRunOccurrence::OTHER_ENTITY => ['keep', $confidence !== null && $confidence < $minimum, $model['reason_he'] ?? trans('studio.decision.other_entity', [], 'he')],
            $class === StudioRunOccurrence::LEGAL_INSTRUMENT && $policy === 'keep' => ['keep', false, trans('studio.decision.legal_keep', [], 'he')],
            $class === StudioRunOccurrence::LEGAL_INSTRUMENT && $policy === 'review' => ['keep', true, trans('studio.decision.legal_review', [], 'he')],
            $class === StudioRunOccurrence::LEGAL_INSTRUMENT => [$model['decision'] ?? 'replace', false, $model['reason_he'] ?? ''],
            $class === StudioRunOccurrence::BRAND_REFERENCE && $ambiguous && ($confidence ?? 0) < $minimum => ['keep', true, trans('studio.decision.low_confidence', [], 'he')],
            $class === StudioRunOccurrence::BRAND_REFERENCE => [$ambiguous ? ($model['decision'] ?? 'keep') : 'replace', false, $model['reason_he'] ?? ''],
            // No answer: an ambiguous reference stays until someone decides;
            // the full name inside legal language follows the policy.
            $ambiguous => ['keep', true, trans('studio.decision.undecided', [], 'he')],
            default => [$policy === 'replace' ? 'replace' : 'keep', $policy !== 'replace', trans('studio.decision.undecided', [], 'he')],
        };

        // A short reference without the article ("מוסד", "ממוסד") is most
        // often another institution ("מוסד הלימודים", "מוסד בנקאי"): never
        // suggested for replacement, and not flagged; a person may still
        // replace one, occurrence by occurrence, seeing its context.
        if (self::indefiniteReference($row)) {
            [$decision, $needsReview, $reason] = ['keep', false, trans('studio.decision.indefinite_reference', [], 'he')];
        }

        return [
            'decision' => $decision,
            'replacement' => StudioMorphology::inflect(
                StudioMorphology::prefixOf((string) $row->variant, (string) $row->pattern),
                (string) $rule['replace'],
                $this->morphologyFor($rule, (string) $row->pattern),
            ),
            'confidence' => $confidence,
            'reason_he' => $reason !== '' ? $reason : trans('studio.decision.name_match', [], 'he'),
            'context_class' => $class,
            'needs_review' => $needsReview,
            'protected' => $class === StudioRunOccurrence::LAW_CITATION,
            'source' => $model === null ? 'policy' : 'ai',
            'model' => $model,
        ];
    }

    /**
     * Rows a person decided, plus — when `$class` is given or null for all —
     * every suggestion accepted as the decision.
     */
    public function acceptSuggestions(StudioRun $run, ?string $class): int
    {
        $query = StudioRunOccurrence::query()
            ->where('run_id', $run->id)
            ->where('protected', false)
            ->whereNull('decision')
            ->whereNotNull('suggestion');

        if ($class !== null) {
            $query->where('context_class', $class);
        }

        $accepted = 0;
        $query->chunkById(500, function (Collection $rows) use (&$accepted) {
            foreach ($rows as $row) {
                // Decided one by one only (see suggest()).
                if (self::indefiniteReference($row)) {
                    continue;
                }

                $decision = $row->suggestion['decision'] ?? null;
                if (in_array($decision, ['replace', 'keep'], true)) {
                    $row->forceFill(['decision' => $decision])->save();
                    $accepted++;
                }
            }
        });

        return $accepted;
    }

    /** A short reference in a form without the article: "מוסד", "ממוסד", "ומוסד". */
    public static function indefiniteReference(StudioRunOccurrence $row): bool
    {
        return $row->kind === StudioRunOccurrence::KIND_AMBIGUOUS
            && ! StudioMorphology::isDefinite(StudioMorphology::prefixOf((string) $row->variant, (string) $row->pattern));
    }

    /**
     * @param  array<string, string>  $decisions  occurrence id => replace|keep
     */
    public function decide(StudioRun $run, array $decisions): int
    {
        $changed = 0;

        foreach (array_chunk(array_keys($decisions), 500) as $ids) {
            $rows = StudioRunOccurrence::query()
                ->where('run_id', $run->id)
                ->whereIn('id', array_filter($ids, [Str::class, 'isUuid']))
                ->where('protected', false)
                ->get();

            foreach ($rows as $row) {
                $decision = $decisions[$row->id] ?? null;
                if (in_array($decision, ['replace', 'keep'], true) || $decision === null) {
                    $row->forceFill(['decision' => $decision])->save();
                    $changed++;
                }
            }
        }

        return $changed;
    }

    /**
     * A digest of every person's decision, so the plan hash changes when a
     * decision does.
     */
    public function decisionsDigest(StudioRun $run): string
    {
        $pairs = StudioRunOccurrence::query()
            ->where('run_id', $run->id)
            ->whereNotNull('decision')
            ->orderBy('id')
            ->get(['id', 'decision'])
            ->map(fn (StudioRunOccurrence $row) => $row->id . ':' . $row->decision)
            ->implode('|');

        return hash('sha256', $pairs);
    }

    /**
     * @return array{total: int, undecided: int, legal: int, protected: int, needs_review: int}
     */
    public function summary(StudioRun $run): array
    {
        $base = StudioRunOccurrence::query()->where('run_id', $run->id);

        return [
            'total' => (clone $base)->count(),
            'undecided' => (clone $base)->where('protected', false)->whereNull('decision')->count(),
            'legal' => (clone $base)->where('context_class', StudioRunOccurrence::LEGAL_INSTRUMENT)->count(),
            'protected' => (clone $base)->where('protected', true)->count(),
            'needs_review' => (clone $base)->where('protected', false)->whereNull('decision')->where('needs_review', true)->count(),
        ];
    }

    /**
     * One prompt for one batch; returns the parsed decisions and a trace.
     *
     * @return array{decisions: array<string, array<string, mixed>>, trace: array<string, mixed>}
     */
    public function ask(array $rule, Collection $rows): array
    {
        $prompt = new DisambiguateOccurrencesPrompt($rule['find'], $rule['replace'], $rows->map(fn (StudioRunOccurrence $row) => [
            'id' => $row->id,
            'pattern' => $row->pattern,
            'before' => $row->before,
            'match' => $row->match,
            'after' => $row->after,
        ])->all());
        $prompt->setGptCompleter($completer = $this->completers->make($prompt->model()));

        $answer = (array) $prompt->execute();
        $decisions = [];

        foreach ((array) ($answer['decisions'] ?? []) as $decision) {
            if (! is_array($decision) || ! is_string($decision['id'] ?? null)
                || ! in_array($decision['decision'] ?? null, ['replace', 'keep'], true)
                || ! in_array($decision['context_class'] ?? null, StudioRunOccurrence::CLASSES, true)) {
                continue;
            }

            $decisions[$decision['id']] = [
                'decision' => $decision['decision'],
                'context_class' => $decision['context_class'],
                'confidence' => is_numeric($decision['confidence'] ?? null) ? (float) $decision['confidence'] : 0.0,
                'reason_he' => Str::limit(trim((string) ($decision['reason_he'] ?? '')), 300, ''),
            ];
        }

        $rendered = $prompt->renderedPrompt();
        $raw = json_encode($answer, JSON_UNESCAPED_UNICODE);

        return [
            'decisions' => $decisions,
            'trace' => [
                'rule_id' => $rule['id'],
                'model' => $prompt->model(),
                'occurrences' => $rows->count(),
                'answered' => count($decisions),
                'prompt_sha256' => hash('sha256', DisambiguateOccurrencesPrompt::SYSTEM_MESSAGE . "\n" . $rendered),
                'response_sha256' => hash('sha256', (string) $raw),
                'input_tokens' => $completer->getInputTokens(),
                'output_tokens' => $completer->getOutputTokens(),
                'at' => now()->toIso8601String(),
            ],
        ];
    }

    /**
     * @param  array<string, array<string, mixed>>  $decisions
     */
    private function store(array $rule, Collection $rows, array $decisions): int
    {
        $stored = 0;

        foreach ($rows as $row) {
            $model = $decisions[$row->id] ?? null;
            $suggestion = $this->suggest($rule, $row, $model);

            $row->forceFill([
                'suggestion' => $suggestion,
                'context_class' => $suggestion['context_class'],
                'protected' => $suggestion['protected'],
                'needs_review' => $suggestion['needs_review'],
            ])->save();

            if ($model !== null) {
                $stored++;
            }
        }

        return $stored;
    }

    private function morphologyFor(array $rule, string $pattern): string
    {
        foreach ($rule['ambiguous'] as $ambiguous) {
            if ($ambiguous['pattern'] === $pattern) {
                return $ambiguous['morphology'];
            }
        }

        return $rule['morphology'];
    }

    private function exceptionClass(string $term): string
    {
        return preg_match('/^(?:חוק|תקנות|פקודת)\s/u', $term) === 1
            ? StudioRunOccurrence::LAW_CITATION
            : StudioRunOccurrence::OTHER_ENTITY;
    }

    /** @return array<string, mixed> */
    private function protectedSuggestion(?string $class): array
    {
        return [
            'decision' => 'keep',
            'replacement' => null,
            'confidence' => 1.0,
            'reason_he' => trans($class === StudioRunOccurrence::LAW_CITATION ? 'studio.decision.law_citation' : 'studio.decision.other_entity', [], 'he'),
            'context_class' => $class,
            'needs_review' => false,
            'protected' => true,
            'source' => 'rule',
            'model' => null,
        ];
    }

    private static function rowKey(string $documentId, string $ruleId, string $kind, string $variant, int $ordinal): string
    {
        return implode('|', [$documentId, $ruleId, $kind, $variant, $ordinal]);
    }

    /** @param list<string> $terms */
    private function byLength(array $terms): array
    {
        usort($terms, static fn (string $a, string $b) => mb_strlen($b) <=> mb_strlen($a));

        return $terms;
    }

    /** @param list<array{int, int}> $spans */
    private function overlaps(array $spans, int $start, int $end): bool
    {
        foreach ($spans as [$from, $to]) {
            if ($start < $to && $end > $from) {
                return true;
            }
        }

        return false;
    }
}
