<?php

use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Prompt;
use App\Service\OpenAi\GptCompleter;

/**
 * How hard the assistant is asked to think, and how much room it has to answer
 * once it has.
 *
 * Both were invisible. The reasoning depth was whatever the provider defaulted
 * to, and the answer ceiling was a single number that reasoning tokens were
 * quietly billed against — so the turns that reasoned hardest had least left to
 * write with, and a reply cut off mid-array is silently repaired into valid
 * JSON holding fewer operations than the model produced. From the owner's side
 * that is an assistant that did one small thing when asked for ten, with
 * nothing anywhere saying it ran out of room. It reads as laziness. It was a
 * budget.
 */
function chatPromptFor(string $ownerRequest, array $blocksByRef = []): FormChatEditPrompt
{
    return new FormChatEditPrompt(
        formPrompt: $ownerRequest,
        formTitle: 'טופס',
        blocksByRef: $blocksByRef,
    );
}

function maxTokensOf(Prompt $prompt): int
{
    $property = new ReflectionProperty(Prompt::class, 'maxTokens');
    $property->setAccessible(true);

    return $property->getValue($prompt);
}

it('asks the editing prompt to think, rather than taking whatever the provider defaults to', function () {
    // Deliberately unset on the base class: a spam check does not deliberate,
    // and paying for it to would be a cost with no product behind it. Stated on
    // the one prompt that has to read a whole form and decide what to leave
    // alone, so it is a decision with a reason beside it rather than a default
    // that can move when a provider changes one.
    expect((new ReflectionClass(Prompt::class))->getDefaultProperties()['reasoningEffort'])->toBeNull()
        ->and((new ReflectionClass(FormChatEditPrompt::class))->getDefaultProperties()['reasoningEffort'])
        ->toBe('medium');
});

it('hands the effort to the completer when the prompt runs', function () {
    $prompt = chatPromptFor('הוסיפו שדה טלפון');
    $completer = new GptCompleter('gpt-5.4-mini', 'test-key');
    $prompt->setGptCompleter($completer);

    $initialize = new ReflectionMethod(FormChatEditPrompt::class, 'initialize');
    $initialize->setAccessible(true);
    $initialize->invoke($prompt);

    $effort = new ReflectionProperty(GptCompleter::class, 'reasoningEffort');
    $effort->setAccessible(true);

    expect($effort->getValue($completer))->toBe('medium');
});

it('sends the reasoning effort to a model that understands it', function () {
    $completer = new GptCompleter('gpt-5.4-mini', 'test-key');
    $completer->setReasoningEffort('medium');

    $method = new ReflectionMethod(GptCompleter::class, 'computeChatCompletion');
    $method->setAccessible(true);
    $method->invoke($completer, [['role' => 'user', 'content' => 'Edit the form.']], 4_000, null);

    $property = new ReflectionProperty(GptCompleter::class, 'completionInput');
    $property->setAccessible(true);

    expect($property->getValue($completer)['reasoning_effort'])->toBe('medium');
});

it('withholds it from a model that would reject the parameter', function () {
    // The completer is still pointed at older chat models by other callers, and
    // an unknown parameter there is a 400 rather than something ignored — which
    // would take out an unrelated feature to add depth to this one.
    $completer = new GptCompleter('gpt-4-turbo', 'test-key');
    $completer->setReasoningEffort('medium');

    $method = new ReflectionMethod(GptCompleter::class, 'computeChatCompletion');
    $method->setAccessible(true);
    $method->invoke($completer, [['role' => 'user', 'content' => 'Edit the form.']], 4_000, null);

    $property = new ReflectionProperty(GptCompleter::class, 'completionInput');
    $property->setAccessible(true);

    expect($property->getValue($completer))->not->toHaveKey('reasoning_effort');
});

it('budgets thinking on top of the answer, not out of it', function () {
    // `max_completion_tokens` caps reasoning and answer together. The smallest
    // possible turn must still clear the answer floor with room to think, or the
    // floor is not a floor.
    $smallest = chatPromptFor('הוסיפו שדה טלפון');

    expect(maxTokensOf($smallest))->toBeGreaterThan(4_000);
});

it('sizes the answer to a form it may have to reproduce in full', function () {
    // "Improve the wording throughout" restates most of the form in one answer,
    // because an `update` repeats its block wholesale. Sizing only for the
    // single longest block left exactly those turns short — the ones an owner
    // notices, because they asked for a lot and got a little.
    $refs = array_map(fn (int $index) => "b{$index}", range(1, 30));

    $short = chatPromptFor('שפרו את הניסוח בכל הטופס', [
        'b1' => ['type' => 'text', 'name' => 'שם'],
    ]);

    $wide = chatPromptFor('שפרו את הניסוח בכל הטופס', array_fill_keys(
        $refs,
        ['type' => 'text', 'name' => str_repeat('שאלה ארוכה ', 40)],
    ));

    expect(maxTokensOf($wide))->toBeGreaterThan(maxTokensOf($short));
});

it('keeps the ceiling, however large the form', function () {
    // The cap is what stops one enormous form turning a single turn into an
    // unbounded charge. Headroom for thinking sits above it and is bounded too.
    $refs = array_map(fn (int $index) => "b{$index}", range(1, 200));

    $enormous = chatPromptFor(str_repeat('א', 100_000), array_fill_keys(
        $refs,
        ['type' => 'text', 'name' => str_repeat('ב', 5_000)],
    ));

    expect(maxTokensOf($enormous))->toBeLessThanOrEqual(32_000 + 6_000);
});

it('refuses to answer an open request with a single token change', function () {
    // "צור מלא דברים" names a scale and leaves the target to the assistant.
    // Answering it with one divider is the same failure as refusing outright,
    // and it is what the owner actually saw.
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;

    expect($template)->toContain('An open request that names a *scale* is a request for that scale.')
        ->and($template)->toContain('Several considered blocks')
        // The economy rule above it was being read as licence to do less than
        // was asked. It is not, and now says so.
        ->and($template)->toContain('It never means fewer than the');
});
