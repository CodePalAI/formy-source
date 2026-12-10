<?php

namespace App\Console\Commands\Formy;

use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use Illuminate\Console\Command;

/**
 * Run one form generation and print what it decided to ask about.
 *
 * The entry point for the clarification eval harness (see `evals/README.md`).
 * Question quality is the one part of this feature that no unit test can hold:
 * `FormClarificationsTest` proves a malformed question is repaired or dropped,
 * but nothing there can tell whether the questions are worth asking, and the
 * thing most likely to make them worse is an edit to the prompt that looks
 * harmless.
 *
 * The failure that matters most is silent. An author who pastes a full
 * specification must be asked nothing — they have already answered everything,
 * and interrogating them is worse than the silence this feature replaced. That
 * is a property of the prompt, not of the code, so it is checked by running the
 * prompt.
 *
 * Prints JSON on stdout and nothing else, so a harness can read it directly.
 * Every generation is a real, billed model call.
 */
class EvalClarificationsCommand extends Command
{
    protected $signature = 'formy:eval-clarifications
        {prompt : The form description, or a JSON envelope {"prompt":…,"style":…,"field_limit":…}}
        {--style=classic : Presentation style (classic|focused)}
        {--field-limit= : Plan field ceiling to generate under, if any}';

    protected $description = 'Generate a form and print its clarification questions as JSON (for prompt evals).';

    public function handle(): int
    {
        [$prompt, $params] = $this->resolveInput();

        try {
            $result = (new GenerateFormPrompt($prompt, $params))->execute();
        } catch (\Throwable $exception) {
            // Reported as data rather than a stack trace: a harness scoring
            // twenty cases wants the failure in the same shape as a pass, and a
            // generation that fell over is a result about the prompt too.
            $this->line(json_encode([
                'error' => $exception->getMessage(),
                'clarifications' => [],
            ], JSON_UNESCAPED_UNICODE));

            return self::FAILURE;
        }

        $blocks = $result['properties'] ?? [];

        $this->line(json_encode([
            'clarifications' => $result['clarifications'] ?? [],
            // Carried so a case can assert on the form as well as the questions
            // — "asked nothing" is only a good outcome if it also built
            // something worth not asking about.
            'title' => $result['title'] ?? '',
            'field_count' => collect($blocks)
                ->reject(fn ($block): bool => str_starts_with((string) ($block['type'] ?? ''), 'nf-'))
                ->count(),
            'block_count' => count($blocks),
        ], JSON_UNESCAPED_UNICODE));

        return self::SUCCESS;
    }

    /**
     * The description and the parameters to generate it under.
     *
     * Accepts a JSON envelope as well as plain text because the eval harness
     * has only one argument to work with: promptfoo renders a prompt and
     * appends it, with no way to vary a flag per case. A corpus that could not
     * vary the presentation style or the plan ceiling would be unable to cover
     * either, and those are exactly the parameters that change what the
     * generator is allowed to build.
     *
     * @return array{0: string, 1: array<string, mixed>}
     */
    private function resolveInput(): array
    {
        $raw = (string) $this->argument('prompt');

        $params = ['presentation_style' => (string) $this->option('style')];

        if ($this->option('field-limit') !== null) {
            $params['field_limit'] = (int) $this->option('field-limit');
        }

        $envelope = json_decode($raw, true);

        if (! is_array($envelope) || ! isset($envelope['prompt'])) {
            return [$raw, $params];
        }

        if (! empty($envelope['style'])) {
            $params['presentation_style'] = (string) $envelope['style'];
        }

        if (! empty($envelope['field_limit'])) {
            $params['field_limit'] = (int) $envelope['field_limit'];
        }

        return [(string) $envelope['prompt'], $params];
    }
}
