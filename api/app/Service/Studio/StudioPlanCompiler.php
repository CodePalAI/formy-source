<?php

namespace App\Service\Studio;

use App\Jobs\Studio\ClassifyStudioOccurrences;
use App\Models\Studio\StudioRun;
use App\Service\AI\Prompts\Studio\CompileStudioPlanPrompt;
use App\Service\AI\Prompts\Studio\StudioArabicLookupPrompt;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Request → plan.
 *
 *  1. Find the strings the request is about (no model: {@see StudioTermExtractor}).
 *  2. Count how they really appear across the selection (the engine's
 *     concordance over the stored text, or the same count done here).
 *  3. Ask the model to compile the plan, grounded in those counts.
 *  4. Let code decide everything the model is not trusted with
 *     ({@see StudioPlan}), attach the real numbers, hash it.
 *  5. Index the occurrences that need judgment and hand them to the
 *     classifier in the background, so the plan is on screen first.
 *
 * Everything the model saw and said is stored on the run: the prompts, their
 * hashes, the model, the raw answer and the resulting plan hash. A replay
 * re-runs the code with that answer; it never asks the model again.
 */
class StudioPlanCompiler
{
    public function __construct(
        private StudioScope $scope,
        private StudioTermExtractor $terms,
        private StudioConcordance $concordance,
        private StudioPlanAnnotator $annotator,
        private StudioOccurrences $occurrences,
        private StudioCompleterFactory $completers,
        private StudioAssets $assets,
        private StudioArabicLookup $lookup,
    ) {
    }

    public function compile(StudioRun $run): StudioRun
    {
        $run->forceFill([
            'status' => StudioRun::STATUS_PLANNING,
            'plan_status' => StudioRun::PLAN_COMPILING,
            'plan_error' => null,
        ])->save();

        try {
            $texts = $this->scope->texts($run);
            $terms = $this->terms->extract((string) $run->instruction, $texts, null, app(StudioProfile::class)->terms((int) $run->workspace_id));
            $profile = $this->concordance->profile($run, $texts, $terms);

            $selection = $this->selection($run);
            $attempts = [];
            $feedback = null;
            $looked = null;
            $lookedCompleter = null;
            $maxAttempts = max(1, (int) config('studio.plan.attempts', 3));

            // Validated in code; what fails goes back to the model with the
            // reasons, and what still fails after the last attempt is taken
            // out and said so, never run.
            for ($attempt = 1; ; $attempt++) {
                $prompt = new CompileStudioPlanPrompt((string) $run->instruction, $selection, $profile, count($texts), $feedback);
                $prompt->setGptCompleter($completer = $this->completers->make($prompt->model()));
                $answer = (array) $prompt->execute();

                // Each Hebrew change's own Arabic row, from what code knows of its names (the
                // workspace's profile, then what the library confirmed before), as on the chat path;
                // for a name it knows none of, one lookup read off the forms' own Arabic.
                $plan = StudioPlan::fromModel($answer);
                $known = StudioEquivalents::forPlan((int) $run->workspace_id, $plan);
                $looked ??= $this->lookup->forPlan((int) $run->workspace_id, $plan, $texts, $known, function (StudioArabicLookupPrompt $lookup) use (&$lookedCompleter): array {
                    $lookup->setGptCompleter($lookedCompleter = $this->completers->make($lookup->model()));
                    // As on the chat path: asked once, for 15 s at most (it could wait about 70 s).
                    $lookedCompleter->capRequestTimeout(max(1, (int) (((array) config('studio.chat.timeouts.arabic_lookup', [15]))[0] ?? 15)));

                    return (array) $lookup->execute();
                });
                $plan = StudioPlan::withArabicRows($plan, [...$known, ...$looked['equivalents']], replaceUnlinked: true);
                $plan = $this->annotator->annotate($run, $plan, $texts);
                $problems = StudioPlanValidator::problems($plan);
                $attempts[] = [
                    'user_prompt_sha256' => hash('sha256', $prompt->systemMessage() . "\n" . $prompt->renderedPrompt()),
                    'raw_response' => json_encode($answer, JSON_UNESCAPED_UNICODE),
                    'problems' => array_column($problems, 'message'),
                    'input_tokens' => $completer->getInputTokens(),
                    'output_tokens' => $completer->getOutputTokens(),
                ];

                if ($problems === [] || $attempt >= $maxAttempts) {
                    break;
                }
                $feedback = implode("\n", array_column($problems, 'message'));
            }

            // Settled, the Arabic rows follow what became of their Hebrew changes.
            $plan = StudioPlanSummary::render(StudioPlan::withArabicState(StudioPlanValidator::settle($plan, $problems)));
            $plan = $this->withLogoPicture($run, $plan);
            $plan['profile'] = [
                'source' => $profile['source'],
                'documents' => $profile['documents'],
                'terms' => array_map(static fn (array $term) => [
                    'term' => $term['term'],
                    'total' => $term['total'],
                    'documents' => $term['documents'],
                ], $profile['terms']),
            ];
            $plan['decisions_digest'] = $this->occurrences->decisionsDigest($run);

            $rendered = $prompt->renderedPrompt();
            $raw = json_encode($answer, JSON_UNESCAPED_UNICODE);
            $hash = StudioPlan::hash($plan);

            $run->forceFill([
                'plan' => $plan,
                'plan_hash' => $hash,
                'scope' => (array) $run->scope + ['versions_sha256' => app(StudioRunService::class)->scopeVersions($run)],
                'plan_status' => StudioRun::PLAN_READY,
                'status' => StudioRun::STATUS_PLANNED,
                'model' => $prompt->model(),
                'counts' => ['total' => count($texts)] + ($run->counts ?? []),
                'llm_trace' => array_merge($run->llm_trace ?? [], [
                    'compile' => [
                        'model' => $prompt->model(),
                        'reasoning_effort' => config('studio.plan.reasoning_effort'),
                        'terms' => $terms,
                        'concordance_source' => $profile['source'],
                        'system_prompt' => $prompt->systemMessage(),
                        'user_prompt' => $rendered,
                        'prompt_sha256' => hash('sha256', $prompt->systemMessage() . "\n" . $rendered),
                        'raw_response' => $raw,
                        'response_sha256' => hash('sha256', (string) $raw),
                        'input_tokens' => array_sum(array_column($attempts, 'input_tokens')),
                        'output_tokens' => array_sum(array_column($attempts, 'output_tokens')),
                        'attempts' => $attempts,
                        'plan_hash' => $hash,
                        'at' => now()->toIso8601String(),
                    ],
                ], $looked['trace'] === null ? [] : [
                    // The Arabic of a name code knew none of, as it was asked and answered.
                    'arabic_lookup' => $looked['trace'] + [
                        'input_tokens' => $lookedCompleter?->getInputTokens(),
                        'output_tokens' => $lookedCompleter?->getOutputTokens(),
                        'at' => now()->toIso8601String(),
                    ],
                ]),
            ])->save();
        } catch (Throwable $exception) {
            Log::warning('Studio plan compile failed', ['run_id' => $run->id, 'error' => $exception->getMessage()]);

            $run->forceFill([
                'status' => StudioRun::STATUS_FAILED,
                'plan_status' => StudioRun::PLAN_FAILED,
                'plan_error' => Str::limit(trans(
                    $exception instanceof \OpenAI\Exceptions\ErrorException || $exception instanceof \OpenAI\Exceptions\TransporterException
                        ? 'studio.run.llm_unavailable'
                        : 'studio.run.compile_failed',
                    [],
                    'he',
                ), 990, ''),
                // The cause, for whoever debugs it; people see plan_error.
                'llm_trace' => array_merge($run->llm_trace ?? [], ['compile_error' => [
                    'class' => $exception::class,
                    'message' => Str::limit($exception->getMessage(), 2000),
                    'at' => now()->toIso8601String(),
                ]]),
            ])->save();
            // No plan came of the request: it is given back.
            app(StudioAiUsage::class)->refund(StudioAiUsage::runKey($run->id), 'plan_failed');

            return $run;
        }

        $this->indexOccurrences($run, $texts);
        app(StudioForecaster::class)->queue($run);

        return $run;
    }

    /**
     * Keep a crop of the old emblem with a plan that replaces it, so the logo
     * rule can show what goes out next to what comes in. Never fatal.
     *
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    public function withLogoPicture(StudioRun $run, array $plan): array
    {
        $replacesLogo = collect($plan['rules'] ?? [])->contains(static fn ($rule) => ($rule['type'] ?? null) === 'replace_logo');

        if (! $replacesLogo || ! config('studio.plan.logo_picture', true)) {
            return $plan;
        }

        try {
            $path = $this->assets->cropOldLogo($run, $this->scope);
        } catch (Throwable $exception) {
            Log::info('Studio old logo crop skipped', ['run_id' => $run->id, 'error' => $exception->getMessage()]);
            $path = null;
        }

        if ($path !== null) {
            $plan['assets'] = ['old_logo_path' => $path] + (array) ($plan['assets'] ?? []);
        }

        return $plan;
    }

    /**
     * Index the occurrences that need judgment and queue their classification.
     *
     * @param  array<string, string>|null  $texts
     */
    public function indexOccurrences(StudioRun $run, ?array $texts = null): void
    {
        $plan = (array) $run->plan;

        if (StudioPlan::renameRules($plan, enabledOnly: false) === []) {
            $run->forceFill(['occurrences_status' => 'ready'])->save();

            return;
        }

        try {
            $this->occurrences->build($run, $plan, $texts ?? $this->scope->texts($run));
            $run->forceFill(['occurrences_status' => 'classifying'])->save();
        } catch (Throwable $exception) {
            Log::warning('Studio occurrence index failed', ['run_id' => $run->id, 'error' => $exception->getMessage()]);
            $run->forceFill(['occurrences_status' => 'failed'])->save();

            return;
        }

        ClassifyStudioOccurrences::start($run->id);
    }

    /**
     * What the model is told about the selection: its size and the health
     * counts that ground logo, fax and version-date rules.
     *
     * @return array<string, mixed>
     */
    private function selection(StudioRun $run): array
    {
        $documents = $this->scope->documents($run);

        $count = static fn (callable $narrow) => $narrow(clone $documents)->count();

        return [
            'documents' => (clone $documents)->count(),
            'formats' => (clone $documents)->toBase()->selectRaw('format, COUNT(*) AS n')->groupBy('format')->pluck('n', 'format'),
            'languages' => (clone $documents)->toBase()->selectRaw('language, COUNT(*) AS n')->whereNotNull('language')->groupBy('language')->pluck('n', 'language'),
            'with_old_name' => $count(fn ($query) => $query->where('old_name_count', '>', 0)),
            'with_old_logo' => $count(fn ($query) => $query->where('has_old_logo', true)),
            'mentioning_fax' => $count(fn ($query) => $query->where('has_fax', true)),
            'mentioning_whatsapp' => $count(fn ($query) => $query->where('has_whatsapp', true)),
            'untagged_pdfs' => $count(fn ($query) => $query->where('format', 'pdf')->where('tagged', false)),
            'outdated_version_date' => $count(fn ($query) => $query->where('outdated_year', true)),
        ];
    }
}
