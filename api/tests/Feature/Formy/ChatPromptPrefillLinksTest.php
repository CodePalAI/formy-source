<?php

use App\Service\AI\FormChat\FormChatPrefillLinks;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;

/*
 * What the assistant is told about personal prefilled links.
 *
 * The behaviour itself is enforced by the executor — `AiChatPrefillLinksTest`
 * — and measured against the model by `evals/chat-scope`. These pin the
 * instructions that make it likely, and the two that must never drift: that
 * bulk send is only described to an owner who can use it, and that nothing is
 * ever said to have been sent.
 */

function prefillPromptText(array $params = [], array $blocksByRef = []): string
{
    $prompt = new FormChatEditPrompt(
        'שאלה, יש לי טופס של קליטת לקוחות ויש שדות שאני צריך לשנות לפני שליחה לכל לקוח. איך עושים את זה?',
        'קליטת לקוח',
        $blocksByRef ?: ['b1' => ['id' => 'client-name', 'type' => 'text', 'name' => 'שם הלקוח']],
        [],
        [],
        $params,
    );

    $build = new ReflectionMethod($prompt, 'buildPrompt');
    $build->setAccessible(true);

    return $build->invoke($prompt);
}

it('describes bulk send only to an owner whose plan includes it', function () {
    $without = prefillPromptText([GeneratedFormCapabilities::PARAM_KEY => ['bulk_send' => false]]);
    $with = prefillPromptText([GeneratedFormCapabilities::PARAM_KEY => ['bulk_send' => true]]);

    expect($without)->not->toContain('שליחה מרוכזת')
        ->and($without)->not->toContain('הורדת קובץ לדוגמה')
        ->and($without)->toContain('Say nothing about sending to a whole list at once')
        ->and($with)->toContain('שליחה מרוכזת')
        ->and($with)->toContain('הורדת קובץ לדוגמה');
});

it('resolves bulk send the way the bulk send screen does, trial included', function () {
    $free = $this->actingAsUser($this->createUser());
    $lite = $this->createUserOnTier('lite');

    expect(GeneratedFormCapabilities::forWorkspace($this->createUserWorkspace($free))['bulk_send'])->toBeFalse()
        ->and(GeneratedFormCapabilities::forWorkspace($this->createUserWorkspace($lite))['bulk_send'])->toBeTrue()
        ->and(GeneratedFormCapabilities::forUser($lite)['bulk_send'])->toBeTrue();

    $trialist = $this->createUser();
    $workspace = $this->createUserWorkspace($trialist);
    $this->startSignatureTrial($trialist, $workspace);

    expect(GeneratedFormCapabilities::forWorkspace($workspace->fresh())['bulk_send'])->toBeFalse()
        ->and(GeneratedFormCapabilities::forUser($trialist->fresh())['bulk_send'])->toBeFalse();
});

it('tells the assistant whether a link can be built, and which fields must be saved first', function () {
    $blocks = [
        'b1' => ['id' => 'client-name', 'type' => 'text', 'name' => 'שם הלקוח'],
        'b2' => ['id' => 'coupon', 'type' => 'text', 'name' => 'קוד קופון'],
    ];

    $never = prefillPromptText([FormChatPrefillLinks::PARAM_CONTEXT => ['saved' => false, 'unsaved_field_ids' => []]], $blocks);
    $partly = prefillPromptText([FormChatPrefillLinks::PARAM_CONTEXT => ['saved' => true, 'unsaved_field_ids' => ['coupon']]], $blocks);
    $saved = prefillPromptText([FormChatPrefillLinks::PARAM_CONTEXT => ['saved' => true, 'unsaved_field_ids' => []]], $blocks);

    expect($never)->toContain('has never been saved, so it has no address yet')
        ->and($partly)->toContain('not saved yet, so no link can carry them until the owner saves the form: b2 (קוד קופון).')
        ->and($saved)->toContain('every field listed above is saved as shown');
});

it('reads the editor against the saved form to find what a link cannot carry yet', function () {
    $saved = [
        ['id' => 'package', 'type' => 'select', 'name' => 'חבילה', 'select' => ['options' => [['id' => 'a', 'name' => 'חבילה 1']]]],
        ['id' => 'price', 'type' => 'number', 'name' => 'מחיר'],
        ['id' => 'heading', 'type' => 'nf-text', 'name' => 'כותרת'],
    ];
    $editor = [
        // Renamed in the editor only: the label is not what decides a link.
        array_replace($saved[0], ['name' => 'החבילה שנבחרה']),
        // A bound the saved form does not have yet changes what a link may carry.
        array_replace($saved[1], ['max_value' => 100]),
        ['id' => 'coupon', 'type' => 'text', 'name' => 'קוד קופון'],
        $saved[2],
    ];

    expect(FormChatPrefillLinks::promptContext($editor, ['properties' => $saved]))
        ->toBe(['saved' => true, 'unsaved_field_ids' => ['price', 'coupon']])
        ->and(FormChatPrefillLinks::promptContext($editor, null))
        ->toBe(['saved' => false, 'unsaved_field_ids' => []]);
});

it('makes the link something the assistant does, without letting it write the link or send it', function () {
    $template = preg_replace('/\s+/u', ' ', FormChatEditPrompt::PROMPT_TEMPLATE);

    expect($template)->toContain('Personal prefilled links — `prefill_links`')
        ->and($template)->toContain('Never write a URL, a field identifier or a query string yourself')
        ->and($template)->toContain('Never put one recipient\'s values into the form itself')
        ->and($template)->toContain('You cannot send anything, and never say you did')
        ->and($template)->toContain('is answered, not built');

    $system = new ReflectionMethod(FormChatEditPrompt::class, 'getSystemMessage');
    $system->setAccessible(true);
    $prompt = (new ReflectionClass(FormChatEditPrompt::class))->newInstanceWithoutConstructor();

    expect($system->invoke($prompt))->toContain('you never say it was sent');
});

it('asks for links in a shape the executor can check, never for a URL', function () {
    $schema = FormChatOperationSchemas::build(['text', 'select']);
    $links = $schema['properties'][FormChatOperationSchemas::PREFILL_LINKS];
    $field = $links['items']['properties']['fields']['items'];

    expect($schema['required'])->toContain(FormChatOperationSchemas::PREFILL_LINKS)
        ->and($links['maxItems'])->toBe(FormChatOperationSchemas::MAX_PREFILL_LINKS)
        ->and($links['items']['required'])->toBe(['recipient', 'fields'])
        ->and($field['required'])->toBe(['ref', 'values', 'lock'])
        ->and(json_encode($links))->not->toContain('"url"');
});
