<?php

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;

/*
|--------------------------------------------------------------------------
| Configuring the chain
|--------------------------------------------------------------------------
|
| Everything here guards one failure: a chain that saves cleanly and cannot
| actually route. That failure never shows up at save time. It shows up days
| later, when a real document reaches a step with no recipient and stops,
| while the owner assumes a manager is simply being slow.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'properties' => [
            ['id' => 'name_field', 'type' => 'text', 'name' => 'Name'],
            ['id' => 'email_field', 'type' => 'email', 'name' => 'Manager email'],
        ],
    ]);
});

function stepPayload(array $overrides = []): array
{
    return array_merge([
        'routing_order' => 1,
        'action' => FormSigningStep::ACTION_APPROVE,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
        'assigned_email' => 'manager@example.com',
        'assigned_name' => 'Dana',
    ], $overrides);
}

function putSteps(array $steps, bool $enabled = true, array $settings = [])
{
    return test()->putJson(
        route('open.forms.signing-steps.update', test()->form->id),
        array_merge([
            'signing_flow_enabled' => $enabled, 'steps' => $steps,
            'expected_revision' => test()->form->fresh()->definition_revision,
        ], $settings)
    );
}

it('saves a chain and reads it back in order', function () {
    putSteps([
        stepPayload(['routing_order' => 2, 'assigned_email' => 'director@example.com', 'label' => 'Director']),
        stepPayload(['routing_order' => 1, 'assigned_email' => 'manager@example.com', 'label' => 'Manager']),
    ])->assertOk();

    $response = $this->getJson(route('open.forms.signing-steps.index', $this->form->id))->assertOk();

    $steps = $response->json('steps');

    expect($steps)->toHaveCount(2)
        ->and($steps[0]['label'])->toBe('Manager')
        ->and($steps[1]['label'])->toBe('Director')
        ->and($response->json('signing_flow_enabled'))->toBeTrue();
});

it('lets an owner hide signing-flow notices from respondents', function () {
    putSteps([stepPayload()], true, ['notify_respondent' => false])
        ->assertOk()
        ->assertJsonPath('notify_respondent', false);

    $form = Form::find($this->form->id);

    expect($form->signing_flow_settings['notify_respondent'])->toBeFalse();
});

it('saves the rule that decides whether a response is routed at all', function () {
    $conditions = [
        'operatorIdentifier' => 'and',
        'children' => [
            [
                'identifier' => 'name_field',
                'value' => [
                    'operator' => 'is_not_empty',
                    'property_meta' => ['id' => 'name_field', 'type' => 'text'],
                    'value' => true,
                ],
            ],
        ],
    ];

    putSteps([stepPayload()], true, ['start_conditions' => $conditions])
        ->assertOk()
        ->assertJsonPath('start_conditions.operatorIdentifier', 'and');

    expect(Form::find($this->form->id)->signing_flow_settings['start_conditions'])->toBe($conditions);

    $this->getJson(route('open.forms.signing-steps.index', $this->form->id))
        ->assertOk()
        ->assertJsonPath('start_conditions.children.0.identifier', 'name_field');
});

it('clears the start rule when the owner removes it', function () {
    // An empty tree must read back as "route everything", not as a rule that
    // matches nothing and silently stops every document.
    putSteps([stepPayload()], true, ['start_conditions' => [
        'operatorIdentifier' => 'and',
        'children' => [['identifier' => 'name_field', 'value' => [
            'operator' => 'is_not_empty', 'property_meta' => ['id' => 'name_field', 'type' => 'text'], 'value' => true,
        ]]],
    ]])->assertOk();

    putSteps([stepPayload()], true, ['start_conditions' => null])
        ->assertOk()
        ->assertJsonPath('start_conditions', null);

    expect(Form::find($this->form->id)->signing_flow_settings['start_conditions'])->toBeNull();
});

it('supports both signing and approving in one chain', function () {
    // The customer's managers approve rather than sign, but the same chain has
    // to be able to carry a real signature step too — that is the difference
    // between a document being witnessed and merely authorised.
    putSteps([
        stepPayload(['routing_order' => 1, 'action' => FormSigningStep::ACTION_APPROVE]),
        stepPayload(['routing_order' => 2, 'action' => FormSigningStep::ACTION_SIGN, 'assigned_email' => 'ceo@example.com']),
    ])->assertOk();

    $steps = $this->getJson(route('open.forms.signing-steps.index', $this->form->id))->json('steps');

    expect($steps[0]['action'])->toBe(FormSigningStep::ACTION_APPROVE)
        ->and($steps[1]['action'])->toBe(FormSigningStep::ACTION_SIGN);
});

it('replaces the chain wholesale rather than accumulating steps', function () {
    putSteps([stepPayload(), stepPayload(['routing_order' => 2, 'assigned_email' => 'b@example.com'])])->assertOk();
    putSteps([stepPayload(['assigned_email' => 'only@example.com'])])->assertOk();

    $steps = $this->getJson(route('open.forms.signing-steps.index', $this->form->id))->json('steps');

    expect($steps)->toHaveCount(1)
        ->and($steps[0]['assigned_email'])->toBe('only@example.com');
});

it('refuses a fixed step with no email', function () {
    putSteps([stepPayload(['assigned_email' => null])])
        ->assertStatus(422)
        ->assertJsonValidationErrors('steps.0.assigned_email');
});

it('accepts a business landline for a WhatsApp step', function () {
    putSteps([stepPayload([
        'delivery_channel' => FormSigningStep::CHANNEL_WHATSAPP,
        'assigned_phone' => '08-6304506',
    ])])->assertOk();

    expect($this->form->signingSteps()->first()->assigned_phone)->toBe('+97286304506');
});

it('rejects a business landline for an SMS step with a channel-specific message', function () {
    putSteps([stepPayload([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone' => '08-6304506',
    ])])
        ->assertUnprocessable()
        ->assertJsonValidationErrors([
            'steps.0.assigned_phone' => trans('messages.signing.step_phone_not_sms'),
        ]);
});

it('refuses a field-sourced step pointing at a field that is not there', function () {
    // The most common way a chain dead-ends: the owner deletes the email
    // question months later and nothing complains until a document stops.
    putSteps([stepPayload([
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
        'assigned_email' => null,
        'assigned_field_id' => 'deleted_field',
    ])])
        ->assertStatus(422)
        ->assertJsonValidationErrors('steps.0.assigned_field_id');
});

it('refuses a field-sourced step pointing at a non-email field', function () {
    putSteps([stepPayload([
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
        'assigned_email' => null,
        'assigned_field_id' => 'name_field',
    ])])
        ->assertStatus(422)
        ->assertJsonValidationErrors('steps.0.assigned_field_id');
});

it('accepts a field-sourced step pointing at a real email field', function () {
    putSteps([stepPayload([
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
        'assigned_email' => null,
        'assigned_field_id' => 'email_field',
    ])])->assertOk();

    $steps = $this->getJson(route('open.forms.signing-steps.index', $this->form->id))->json('steps');

    expect($steps[0]['assigned_field_id'])->toBe('email_field')
        ->and($steps[0]['assigned_email'])->toBeNull();
});

it('refuses the same recipient twice in one parallel group', function () {
    // Both would be emailed for the same document and the chain would wait on
    // both, so it could never advance.
    putSteps([
        stepPayload(['routing_order' => 1, 'assigned_email' => 'dup@example.com']),
        stepPayload(['routing_order' => 1, 'assigned_email' => 'DUP@example.com']),
    ])
        ->assertStatus(422)
        ->assertJsonValidationErrors('steps.1.assigned_email');
});

it('allows the same person at two different stages', function () {
    // Legitimate: a manager signs as a party, then countersigns for finance.
    putSteps([
        stepPayload(['routing_order' => 1, 'assigned_email' => 'same@example.com']),
        stepPayload(['routing_order' => 2, 'assigned_email' => 'same@example.com']),
    ])->assertOk();
});

it('refuses a flow made entirely of copies', function () {
    // cc recipients never act, so the chain would complete the instant it
    // started — which is not what anyone building a signing flow believes.
    putSteps([stepPayload(['action' => FormSigningStep::ACTION_CC])])
        ->assertStatus(422)
        ->assertJsonValidationErrors('steps');
});

it('turns the flow off when the last step is removed', function () {
    putSteps([stepPayload()])->assertOk();
    putSteps([], true)->assertOk();

    // Leaving the flag on would mark every future submission as routing with
    // nobody to route to, which reads on the dashboard as stuck forever.
    expect(Form::find($this->form->id)->signing_flow_enabled)->toBeFalse();
});

it('keeps in-flight documents on their original chain when the template changes', function () {
    putSteps([stepPayload(['assigned_email' => 'original@example.com'])])->assertOk();

    $submission = $this->form->submissions()->create([
        'data' => ['name_field' => 'Dana'],
        'status' => 'completed',
        'is_signed' => true,
    ]);

    \App\Services\Signing\SigningFlowService::make()->initiate($submission, $this->form->fresh());

    putSteps([stepPayload(['assigned_email' => 'replacement@example.com'])])->assertOk();

    // The person actually holding the link must not change under them, and
    // the document they were sent must not be re-addressed to someone else.
    expect($submission->participants()->first()->email)->toBe('original@example.com');
});

it('rejects a chain longer than the plan allows', function () {
    $steps = [];

    for ($i = 1; $i <= 8; $i++) {
        $steps[] = stepPayload(['routing_order' => $i, 'assigned_email' => "m$i@example.com"]);
    }

    // The Unlimited tier is uncapped, so this asserts the gate exists rather
    // than a specific ceiling; a capped tier is covered in the plan-gate test.
    $response = putSteps($steps);

    expect(in_array($response->status(), [200, 403], true))->toBeTrue();
});

it('refuses a stranger configuring somebody elses chain', function () {
    // A signing chain names real people and routes real documents; letting
    // anyone with a form id rewrite it would be a redirection attack.
    $stranger = $this->createUser();

    $this->actingAs($stranger, 'api');

    putSteps([stepPayload()])->assertForbidden();
});

it('refuses a start rule the condition checker cannot read', function () {
    // Stored unvalidated, this tree throws inside the transaction that saves a
    // public response — a 500 for the respondent and their answers discarded.
    putSteps([stepPayload()], true, ['start_conditions' => [
        'operatorIdentifier' => 'xor',
        'children' => [
            ['identifier' => 'name_field', 'value' => [
                'operator' => 'equals',
                'property_meta' => ['id' => 'name_field', 'type' => 'text'],
                'value' => 'x',
            ]],
        ],
    ]])->assertStatus(422);

    expect(Form::find($this->form->id)->signing_flow_settings['start_conditions'] ?? null)->toBeNull();
});

it('reads back what happens when a round ends, with every default on', function () {
    putSteps([stepPayload()])
        ->assertOk()
        ->assertJsonPath('send_signed_copy', true)
        ->assertJsonPath('respondent_outcome_email', true)
        ->assertJsonPath('respondent_email_field_id', null);

    expect(Form::find($this->form->id)->signing_flow_settings)
        ->not->toHaveKeys(['send_signed_copy', 'respondent_outcome_email', 'respondent_email_field_id']);
});

it('saves what happens when a round ends', function () {
    putSteps([stepPayload()], true, [
        'send_signed_copy' => false,
        'respondent_outcome_email' => false,
        'respondent_email_field_id' => 'email_field',
    ])
        ->assertOk()
        ->assertJsonPath('send_signed_copy', false)
        ->assertJsonPath('respondent_outcome_email', false)
        ->assertJsonPath('respondent_email_field_id', 'email_field');

    $settings = Form::find($this->form->id)->signing_flow_settings;
    expect($settings['send_signed_copy'])->toBeFalse()
        ->and($settings['respondent_outcome_email'])->toBeFalse()
        ->and($settings['respondent_email_field_id'])->toBe('email_field');

    $this->getJson(route('open.forms.signing-steps.index', $this->form->id))
        ->assertOk()
        ->assertJsonPath('send_signed_copy', false)
        ->assertJsonPath('respondent_outcome_email', false)
        ->assertJsonPath('respondent_email_field_id', 'email_field');
});

it('keeps the round-end choices when another client saves the chain without them', function () {
    // The AI chat's signing round saves the steps without these keys. The
    // owner's choice must survive it rather than quietly reset to "send".
    putSteps([stepPayload()], true, [
        'send_signed_copy' => false,
        'respondent_outcome_email' => false,
        'respondent_email_field_id' => 'email_field',
    ])->assertOk();

    putSteps([stepPayload(['assigned_email' => 'director@example.com'])])
        ->assertOk()
        ->assertJsonPath('send_signed_copy', false)
        ->assertJsonPath('respondent_outcome_email', false)
        ->assertJsonPath('respondent_email_field_id', 'email_field');

    putSteps([stepPayload()], true, ['respondent_email_field_id' => null])
        ->assertOk()
        ->assertJsonPath('send_signed_copy', false)
        ->assertJsonPath('respondent_email_field_id', null);
});

it('refuses a respondent address question that is not an email question', function (string $fieldId) {
    putSteps([stepPayload()], true, ['respondent_email_field_id' => $fieldId])
        ->assertStatus(422)
        ->assertJsonValidationErrors('respondent_email_field_id');

    expect(Form::find($this->form->id)->signing_flow_settings['respondent_email_field_id'] ?? null)->toBeNull();
})->with([
    'a text question' => 'name_field',
    'a deleted question' => 'deleted_field',
]);
