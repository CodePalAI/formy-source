<?php

use App\Models\Forms\FormSigningStep;

/*
|--------------------------------------------------------------------------
| Validating the delivery channel
|--------------------------------------------------------------------------
|
| Every rule here exists to move a failure forward in time. A step that asks
| for WhatsApp but has nowhere to send it saves perfectly happily and then
| fails on a real submission days later, when a manager never hears about a
| document and nobody knows why. Rejecting it at save time costs the owner
| five seconds; catching it at send time costs them a deal.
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
            ['id' => 'phone_field', 'type' => 'phone_number', 'name' => 'Mobile'],
        ],
    ]);
});

function channelPayload(array $overrides = []): array
{
    return array_merge([
        'routing_order' => 1,
        'action' => FormSigningStep::ACTION_APPROVE,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
        'assigned_email' => 'manager@example.com',
        'assigned_name' => 'Dana',
    ], $overrides);
}

function putChannelSteps(array $steps)
{
    return test()->putJson(
        route('open.forms.signing-steps.update', test()->form->id),
        ['expected_revision' => test()->form->definition_revision, 'signing_flow_enabled' => true, 'steps' => $steps]
    );
}

it('accepts a step with no channel and treats it as email', function () {
    putChannelSteps([channelPayload()])->assertOk();

    expect(FormSigningStep::first()->delivery_channel)->toBe(FormSigningStep::CHANNEL_EMAIL);
});

it('saves each supported channel', function (string $channel) {
    putChannelSteps([channelPayload([
        'delivery_channel' => $channel,
        'assigned_phone' => '052-234-5678',
    ])])->assertOk();

    expect(FormSigningStep::first()->delivery_channel)->toBe($channel);
})->with([
    FormSigningStep::CHANNEL_EMAIL,
    FormSigningStep::CHANNEL_SMS,
    FormSigningStep::CHANNEL_WHATSAPP,
]);

it('rejects a channel it does not have a transport for', function () {
    putChannelSteps([channelPayload(['delivery_channel' => 'telegram'])])
        ->assertJsonValidationErrors('steps.0.delivery_channel');
});

it('refuses a phone channel with nowhere to send', function (string $channel) {
    putChannelSteps([channelPayload(['delivery_channel' => $channel])])
        ->assertJsonValidationErrors('steps.0.assigned_phone');
})->with([FormSigningStep::CHANNEL_SMS, FormSigningStep::CHANNEL_WHATSAPP]);

it('refuses a landline, which can never receive the message', function () {
    // The dangerous input: valid number, wrong kind. It would look like a
    // successful send right up until nobody ever replies.
    putChannelSteps([channelPayload([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone' => '03-6100000',
    ])])->assertJsonValidationErrors('steps.0.assigned_phone');
});

it('refuses a number that is not a number', function () {
    putChannelSteps([channelPayload([
        'delivery_channel' => FormSigningStep::CHANNEL_WHATSAPP,
        'assigned_phone' => 'call me',
    ])])->assertJsonValidationErrors('steps.0.assigned_phone');
});

it('accepts a phone field instead of a fixed number', function () {
    // The phone equivalent of from_field assignment: the respondent supplies
    // their own manager's mobile.
    putChannelSteps([channelPayload([
        'delivery_channel' => FormSigningStep::CHANNEL_WHATSAPP,
        'assigned_phone_field_id' => 'phone_field',
    ])])->assertOk();

    expect(FormSigningStep::first()->assigned_phone_field_id)->toBe('phone_field');
});

it('accepts a plain text field as a phone source', function () {
    // Hebrew forms in the wild routinely collect a mobile in a text field.
    // Refusing those would make the feature unusable on exactly the forms
    // most likely to want it; the number is still validated at send time.
    putChannelSteps([channelPayload([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone_field_id' => 'name_field',
    ])])->assertOk();
});

it('refuses a phone field that cannot hold a phone', function () {
    // Same failure mode as pointing a step at a deleted email field: saves
    // cleanly, dead-ends on a real submission.
    putChannelSteps([channelPayload([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone_field_id' => 'email_field',
    ])])->assertJsonValidationErrors('steps.0.assigned_phone_field_id');
});

it('does not ask for a phone when the channel is email', function () {
    putChannelSteps([channelPayload([
        'delivery_channel' => FormSigningStep::CHANNEL_EMAIL,
        'assigned_phone' => null,
    ])])->assertOk();
});

it('explains the problem in Hebrew', function () {
    // These messages are read by Hebrew-speaking form owners in the editor.
    // A missing key renders as "messages.signing.step_phone_required".
    foreach (['step_phone_required', 'step_phone_invalid', 'step_phone_field_missing'] as $key) {
        expect(trans("messages.signing.$key", [], 'he'))
            ->not->toBe("messages.signing.$key")
            ->and(trans("messages.signing.$key", [], 'en'))
            ->not->toBe("messages.signing.$key");
    }
});

it('reads the channel settings back so the editor can show them', function () {
    // The builder repopulates itself entirely from this endpoint. A field the
    // controller forgets to return is not a display bug: the next save sends
    // the step back without it, silently reverting the owner's channel to
    // email and their phone number to nothing.
    putChannelSteps([channelPayload([
        'delivery_channel' => FormSigningStep::CHANNEL_WHATSAPP,
        'assigned_phone' => '052-234-5678',
    ])])->assertOk();

    $step = $this->getJson(route('open.forms.signing-steps.index', $this->form->id))
        ->assertOk()
        ->json('steps.0');

    expect($step['delivery_channel'])->toBe(FormSigningStep::CHANNEL_WHATSAPP)
        // Normalised on the way in, so the editor shows the canonical form
        // rather than whatever the owner happened to type.
        ->and($step['assigned_phone'])->toBe('+972522345678')
        ->and($step)->toHaveKey('assigned_phone_field_id');
});

it('survives a save-load-save round trip without losing the channel', function () {
    // The failure this guards against: load returns a step, the editor sends
    // it straight back, and anything the read path dropped is now gone from
    // the database too.
    putChannelSteps([channelPayload([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'assigned_phone_field_id' => 'phone_field',
    ])])->assertOk();

    $configuration = $this->getJson(route('open.forms.signing-steps.index', $this->form->id))
        ->assertOk()->json();

    // Exactly what the builder posts back: the payload it was given.
    $this->putJson(
        route('open.forms.signing-steps.update', $this->form->id),
        [
            'expected_revision' => $configuration['definition_revision'],
            'signing_flow_enabled' => true, 'steps' => $configuration['steps'],
        ],
    )->assertOk();

    $step = FormSigningStep::first();

    expect($step->delivery_channel)->toBe(FormSigningStep::CHANNEL_SMS)
        ->and($step->assigned_phone_field_id)->toBe('phone_field');
});
