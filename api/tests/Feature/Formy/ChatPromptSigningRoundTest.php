<?php

use App\Models\Forms\FormSigningStep;
use App\Service\AI\FormChat\FormChatSigningRound;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;

/*
 * What the assistant is told about the signing round, and what the job tells
 * it about this form's round.
 *
 * The rules are enforced by the executor — `FormChatSigningRoundTest`,
 * `AiChatSigningRoundTest` — and measured against the model by
 * `evals/chat-scope`. These pin the instructions that make the right request
 * likely, the labels they quote, and the round the job reads.
 */

function signingRoundPromptText(array $params = []): string
{
    $prompt = new FormChatEditPrompt(
        'אחרי שהלקוח חותם גם אני חותם',
        'הסכם שירות',
        ['b1' => ['id' => 'client-email', 'type' => 'email', 'name' => 'אימייל הלקוח']],
        [],
        [],
        $params,
    );

    $build = new ReflectionMethod($prompt, 'buildPrompt');
    $build->setAccessible(true);

    return $build->invoke($prompt);
}

/** The section of the template that teaches the round. */
function signingRoundSection(): string
{
    $template = FormChatEditPrompt::PROMPT_TEMPLATE;
    $start = strpos($template, 'The signing round — `set_signing_round`');
    expect($start)->not->toBeFalse('The signing round section has been renamed or removed.');
    $end = strpos($template, 'Connecting an address', $start);

    return substr($template, $start, $end - $start);
}

it('teaches the round as a request the owner confirms, with addresses only from the owner', function () {
    // One line of prose, however the template wraps it.
    $section = preg_replace('/\s+/u', ' ', signingRoundSection());

    expect($section)->toContain('ask never assert')
        ->toContain('`keep`')
        ->toContain('`me`')
        ->toContain('exactly as the owner wrote it')
        ->toContain('Never put an address together from a name')
        ->toContain('never say the round is set up, saved or active');
});

it('quotes only labels the signing builder renders', function () {
    $locale = json_decode(file_get_contents(base_path('../client/i18n/lang/he.json')), true, flags: JSON_THROW_ON_ERROR);
    $signing = $locale['editor']['signing'];

    preg_match_all('/"([^"]*[\x{0590}-\x{05FF}][^"]*)"/u', signingRoundSection(), $matches);

    expect($matches[1])->not->toBeEmpty();
    foreach (array_unique($matches[1]) as $label) {
        expect(in_array($label, $signing, true))->toBeTrue("The signing section quotes \"{$label}\", which the builder does not render.");
    }
});

it('shows the model this form\'s round under the keys it keeps steps by', function () {
    $text = signingRoundPromptText([
        FormChatSigningRound::PARAM_CONTEXT => [
            'saved' => true, 'form_id' => 9, 'enabled' => true, 'max_steps' => 5, 'document_supported' => true,
            'owner_email' => 'owner@example.com',
            'steps' => [[
                'id' => 1, 'routing_order' => 1, 'action' => FormSigningStep::ACTION_APPROVE,
                'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD, 'assigned_email' => null,
                'assigned_field_id' => 'client-email', 'assigned_name' => null, 'label' => 'אישור הלקוח',
                'delivery_channel' => 'email',
            ]],
        ],
    ]);

    expect($text)->toContain("<current_signing_round>\n")
        ->toContain('- s1: approve — the address answered in b1 — step title "אישור הלקוח"')
        ->toContain('Participants this plan allows in one round: 5');

    expect(signingRoundPromptText())->toContain('The form has never been saved, so it has no signing round');
});

it('offers the round in the answer schema, strictly, beside the mode switch', function () {
    $schema = FormChatOperationSchemas::build();
    $round = collect($schema['properties']['form_operations']['items']['anyOf'])->firstWhere('title', 'SetSigningRound');

    expect($round)->not->toBeNull()
        ->and($round['required'])->toBe(['action', 'enabled', 'steps'])
        ->and($round['additionalProperties'])->toBeFalse()
        ->and($round['properties']['steps']['items']['required'])->toBe(array_keys($round['properties']['steps']['items']['properties']))
        ->and($round['properties']['steps']['items']['properties']['action']['enum'])->toBe(FormSigningStep::ACTIONS);
});

it('reads the round the form has, the plan\'s cap and the owner\'s address', function () {
    $owner = $this->actingAsUser($this->createUser());
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, ['properties' => [['id' => 'client-email', 'type' => 'email', 'name' => 'אימייל']]]);
    $form->signingSteps()->create(['routing_order' => 2, 'action' => 'cc', 'assignment_mode' => 'fixed', 'assigned_email' => 'office@example.com']);
    $form->signingSteps()->create(['routing_order' => 1, 'action' => 'sign', 'assignment_mode' => 'from_field', 'assigned_field_id' => 'client-email']);
    $form->forceFill(['signing_flow_enabled' => true])->save();

    $context = FormChatSigningRound::context($form->fresh(), $workspace, $owner);

    expect($context['saved'])->toBeTrue()
        ->and($context['form_id'])->toBe($form->id)
        ->and($context['revision'])->toBe($form->fresh()->definition_revision)
        ->and($context['enabled'])->toBeTrue()
        ->and(array_column($context['steps'], 'action'))->toBe(['sign', 'cc'])
        ->and($context['steps'][0])->toBe($form->signingSteps()->orderBy('routing_order')->first()->toConfigurationArray())
        ->and($context['owner_email'])->toBe($owner->email)
        ->and($context['document_supported'])->toBeTrue()
        ->and(FormChatSigningRound::context(null, $workspace, $owner))->toBe(['saved' => false]);
});
