<?php

use App\Service\AI\Prompts\Prompt;
use App\Service\AI\Usage\AiUsagePricing;
use App\Service\Studio\StudioAiCalls;

uses(Tests\TestCase::class);

/*
 * Every model Document Studio can ask is priced in the usage log
 * (config/ai_usage.php, from OpenAI's published rates), so a call to it is
 * metered with what it cost, never as tokens alone. gpt-6-sol, October 24:
 * priced for the review (config/review.php), not for the usage log, so the
 * chat's calls to it in B's evals were metered unpriced.
 */
it('prices every model Document Studio can ask, and its chat models at every tier and context a leg can ask', function () {
    // The chat models a deploy may set (FORMY_STUDIO_CHAT_MODEL): today's, and the one evaluated to replace it.
    $chat = ['gpt-6.1-sol', 'gpt-6-sol'];
    $models = array_values(array_unique([
        ...StudioAiCalls::models(),
        ...$chat,
        Prompt::AUTHORING_MODEL,
        Prompt::INTERNAL_MODEL,
        ...array_map(static fn (string $use) => (string) config("studio.{$use}.model"), ['plan', 'disambiguation', 'chat', 'describe', 'generate']),
    ]));

    $unpriced = [];
    // Each at Standard, the tier a call is sent at, with its cached input: what most calls are.
    foreach ($models as $model) {
        $rates = AiUsagePricing::rates($model, null, 'default', 1_000);
        if ($rates === null || ! isset($rates['cached_input'])) {
            $unpriced[] = "{$model} default";
        }
    }
    // The chat models at every tier `studio:ai-calls` lets a leg ask, and over 272K tokens too.
    foreach ($chat as $model) {
        foreach (StudioAiCalls::TIERS as $tier) {
            foreach (['short' => 1_000, 'long' => 300_000] as $context => $prompt) {
                $rates = AiUsagePricing::rates($model, null, $tier, $prompt);
                if ($rates === null || ! isset($rates['cached_input'], $rates['cache_write'])) {
                    $unpriced[] = "{$model} {$tier} {$context}";
                }
            }
        }
    }

    expect($models)->toContain('gpt-6-sol', 'gpt-6-astra', 'gpt-5.6-terra')
        ->and($unpriced)->toBe([])
        // As the review prices it, at Standard.
        ->and(array_intersect_key(AiUsagePricing::rates('gpt-6-sol', null, 'default', 1_000), array_flip(['input', 'cached_input', 'output'])))
        ->toEqual(config('review.prices.gpt-6-sol'));
});

it('meters a call to gpt-6-sol at its published rates, cached and uncached, short and long', function () {
    expect(AiUsagePricing::rates('gpt-6-sol', null, 'default', 12_000))->toBe(['input' => 2.00, 'cached_input' => 0.20, 'cache_write' => 2.50, 'output' => 10.00])
        ->and(AiUsagePricing::rates('gpt-6-sol', null, 'priority', 300_000))->toBe(['input' => 8.00, 'cached_input' => 0.80, 'cache_write' => 10.00, 'output' => 30.00])
        // A dated snapshot the response names is its alias.
        ->and(AiUsagePricing::rates('gpt-6-sol', 'gpt-6-sol-2026-09-30', 'flex', 1_000))->toBe(['input' => 1.00, 'cached_input' => 0.10, 'cache_write' => 1.25, 'output' => 5.00])
        // Not on the page: unpriced, never guessed.
        ->and(AiUsagePricing::rates('gpt-6-sol', null, 'ultrafast', 1_000))->toBeNull();
});
