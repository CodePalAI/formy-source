<?php

use App\Models\Forms\FormSigningStep;
use App\Mail\Forms\SigningInvitationMail;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;

/*
|--------------------------------------------------------------------------
| Sending one filled-in document for signature, from an automation
|--------------------------------------------------------------------------
|
| The gap this closes was reported plainly by an agency owner: their CRM knows
| which package a client bought and what they agreed to pay, and there was no
| way to get those figures onto the contract the client opens. The API listed
| forms and streamed submissions back; it could not start one.
|
| The two properties that matter here are the same two the bulk sender has, for
| the same reasons:
|
|  1. The values a caller sends arrive on the document, and only the ones that
|     name a real field — a mistyped key is refused at the boundary rather than
|     written into a submission where nothing displays it.
|  2. A caller-supplied value can never decide who is asked to sign. Routing is
|     applied after the prefill and overwrites it, so a crafted request cannot
|     redirect somebody else's contract to an inbox of its choosing.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);

    Mail::fake();

    $this->owner = $this->createProUser();
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'visibility' => 'public',
        'properties' => [
            ['id' => 'signer_email', 'type' => 'email', 'name' => 'מייל החותם'],
            ['id' => 'package', 'type' => 'text', 'name' => 'חבילת השירות שנרכשה'],
            ['id' => 'monthly_fee', 'type' => 'number', 'name' => 'תמורה חודשית'],
            ['id' => 'signer_phone', 'type' => 'phone_number', 'name' => 'טלפון החותם'],
        ],
    ]);

    $this->form->signing_flow_enabled = true;
    $this->form->save();

    FormSigningStep::create([
        'form_id' => $this->form->id,
        'routing_order' => 1,
        'action' => FormSigningStep::ACTION_SIGN,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
        'assigned_field_id' => 'signer_email',
    ]);

    $this->endpoint = '/external/forms/' . $this->form->id . '/signing-requests';
});

it('sends a document that already carries the agreed terms', function () {
    Sanctum::actingAs($this->owner, ['forms-write']);

    $response = $this->postJson($this->endpoint, [
        'expected_form_revision' => $this->form->fresh()->definition_revision,
        'email' => 'client@example.com',
        'data' => ['package' => 'חבילה 1', 'monthly_fee' => 8000],
    ]);

    $response->assertCreated()
        ->assertJsonPath('data.package', 'חבילה 1')
        ->assertJsonPath('data.monthly_fee', 8000)
        ->assertJsonPath('email', 'client@example.com');

    $submission = $this->form->submissions()->latest('id')->first();

    expect($submission->data['package'])->toBe('חבילה 1')
        ->and($submission->data['monthly_fee'])->toBe(8000)
        // The chain started, rather than the submission simply being stored.
        ->and($submission->routing_status)->not->toBeNull();

    // The assertion that matters, and the one whose absence let this ship
    // broken: a participant row is not an invitation. Creating the chain and
    // returning 201 without ever mailing anybody produces a contract the CRM
    // believes is out for signature, that no signer has heard of, holding
    // signed-document quota no sweep will ever release.
    Mail::assertQueued(SigningInvitationMail::class, 1);

    $participant = $submission->participants()->first();

    // A hash rather than the token: the raw value exists only on its way into
    // the email. Its presence is what proves a link was actually minted.
    expect($participant->invited_at)->not->toBeNull()
        ->and($participant->access_token_hash)->not->toBeNull()
        ->and($participant->token_expires_at)->not->toBeNull();
});

it('refuses a key that names no field instead of dropping it', function () {
    // The failure this prevents is quiet: a hundred contracts sent with an
    // empty price, discovered when one comes back signed.
    Sanctum::actingAs($this->owner, ['forms-write']);

    $this->postJson($this->endpoint, [
        'expected_form_revision' => $this->form->fresh()->definition_revision,
        'email' => 'client@example.com',
        'data' => ['pakcage' => 'חבילה 1'],
    ])->assertStatus(422)->assertJsonValidationErrors('data');

    expect($this->form->submissions()->count())->toBe(0);
});

it('refuses a value it cannot put on the document instead of dropping it', function () {
    // The other half of the same promise. A known field id with a value we
    // cannot carry — a CRM mapping a currency *object* into a price field — was
    // accepted with a 201 and silently dropped, which is the identical quiet
    // failure wearing a valid key.
    Sanctum::actingAs($this->owner, ['forms-write']);

    $this->postJson($this->endpoint, [
        'expected_form_revision' => $this->form->fresh()->definition_revision,
        'email' => 'client@example.com',
        'data' => ['package' => ['amount' => 8000, 'currency' => 'ILS']],
    ])->assertStatus(422)->assertJsonValidationErrors('data');

    expect($this->form->submissions()->count())->toBe(0);
});

it('never lets the caller choose who signs', function () {
    // `signer_email` is what the chain routes on. A value sent for it must be
    // overwritten by the recipient address, not honoured.
    Sanctum::actingAs($this->owner, ['forms-write']);

    $this->postJson($this->endpoint, [
        'expected_form_revision' => $this->form->fresh()->definition_revision,
        'email' => 'client@example.com',
        'data' => ['signer_email' => 'attacker@example.com', 'package' => 'חבילה 1'],
    ])->assertCreated();

    $submission = $this->form->submissions()->latest('id')->first();

    expect($submission->data['signer_email'])->toBe('client@example.com')
        ->and($submission->data['package'])->toBe('חבילה 1');
});

it('refuses a token that was not given write access to forms', function () {
    Sanctum::actingAs($this->owner, ['forms-read']);

    $this->postJson($this->endpoint, [
        'email' => 'client@example.com', 'expected_form_revision' => $this->form->fresh()->definition_revision,
    ])
        ->assertForbidden();

    expect($this->form->submissions()->count())->toBe(0);
});

it('will not start a document on a form that routes nowhere', function () {
    // Reported as sent is worse than reported as failed, because only one of
    // the two gets chased.
    $this->form->signingSteps()->delete();
    $this->form->refresh();

    Sanctum::actingAs($this->owner, ['forms-write']);

    $this->postJson($this->endpoint, [
        'email' => 'client@example.com', 'expected_form_revision' => $this->form->definition_revision,
    ])
        ->assertStatus(422)
        // An automation shows its own words, not ours (Zapier requires
        // English), so the refusal carries a code it can act on.
        ->assertJsonPath('code', 'no_recipient_step');

    expect($this->form->submissions()->count())->toBe(0);
});

it('will not let one workspace start a document on another workspace form', function () {
    // Not found rather than forbidden: a stranger should not learn that this
    // form exists, which is the convention the contact routes already follow.
    $stranger = $this->createProUser();
    Sanctum::actingAs($stranger, ['forms-write']);

    $this->postJson($this->endpoint, [
        'email' => 'client@example.com', 'expected_form_revision' => $this->form->fresh()->definition_revision,
    ])
        ->assertNotFound();

    expect($this->form->submissions()->count())->toBe(0);
});

it('tells a stranger nothing about the fields of a form they cannot reach', function () {
    // The 422 for an unknown key names the keys that *are* real, so it has to
    // stay behind the ownership check. With validation running first, a caller
    // could walk form ids posting candidate keys and read back the field list
    // of every form on the platform — and learn which forms exist at all.
    $stranger = $this->createProUser();
    Sanctum::actingAs($stranger, ['forms-write']);

    $this->postJson($this->endpoint, [
        'expected_form_revision' => $this->form->fresh()->definition_revision,
        'email' => 'client@example.com',
        'data' => ['pakcage' => 'probe'],
    ])->assertNotFound();
});

it('never lets the caller choose which number the signing link is texted to', function () {
    // The email case has a sibling that is easier to miss: a step delivering
    // over SMS reads the number from an answer, so a prefilled phone field is a
    // way to have somebody else's contract sent to your handset.
    $this->form->signingSteps()->first()->update([
        'assigned_phone_field_id' => 'signer_phone',
    ]);

    Sanctum::actingAs($this->owner, ['forms-write']);

    $this->postJson($this->endpoint, [
        'expected_form_revision' => $this->form->fresh()->definition_revision,
        'email' => 'client@example.com',
        'data' => ['package' => 'חבילה 1', 'signer_phone' => '+972500000000'],
    ])->assertCreated();

    $submission = $this->form->submissions()->latest('id')->first();

    expect($submission->data)->not->toHaveKey('signer_phone')
        ->and($submission->data['package'])->toBe('חבילה 1');
});

it('does not start signing from an absent or stale reviewed form version', function () {
    Sanctum::actingAs($this->owner, ['forms-write']);
    $this->postJson($this->endpoint, ['email' => 'client@example.com'])->assertStatus(428);
    $base = $this->form->fresh()->definition_revision;
    $this->form->refresh()->update(['title' => 'Changed source']);
    $this->postJson($this->endpoint, [
        'email' => 'client@example.com', 'expected_form_revision' => $base,
    ])->assertStatus(412);
    expect($this->form->submissions()->count())->toBe(0);
    Mail::assertNothingOutgoing();
});

it('refuses a document no step can be addressed for, with a code, instead of a server error', function () {
    // A second step addressed to a fixed recipient whose address was never
    // filled in: initiation resolves nobody for it and sends nothing. That used
    // to surface as a 500, which an automation reports as "Formy is down".
    FormSigningStep::create([
        'form_id' => $this->form->id,
        'routing_order' => 2,
        'action' => FormSigningStep::ACTION_SIGN,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
        'assigned_email' => null,
    ]);

    Sanctum::actingAs($this->owner, ['forms-write']);

    $this->postJson($this->endpoint, [
        'expected_form_revision' => $this->form->fresh()->definition_revision,
        'email' => 'client@example.com',
    ])
        ->assertStatus(422)
        ->assertJsonPath('code', 'routes_nowhere');

    expect($this->form->submissions()->count())->toBe(0);
    Mail::assertNothingOutgoing();
});

it('answers the hourly invitation cap with a 429 an automation can wait out', function () {
    \Illuminate\Support\Carbon::setTestNow('2026-10-18 10:15:00');
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 1]);
    \Illuminate\Support\Facades\Cache::put(
        sprintf('signing:invites:%d:%s', $this->workspace->id, now()->format('YmdH')),
        1,
        now()->addHour()
    );

    Sanctum::actingAs($this->owner, ['forms-write']);

    try {
        $this->postJson($this->endpoint, [
            'expected_form_revision' => $this->form->fresh()->definition_revision,
            'email' => 'client@example.com',
        ])
            ->assertStatus(429)
            ->assertJsonPath('code', 'invite_cap_reached')
            // The allowance is per clock hour, so this is the 45 minutes left.
            ->assertHeader('Retry-After', '2700');
    } finally {
        \Illuminate\Support\Carbon::setTestNow();
    }

    expect($this->form->submissions()->count())->toBe(0);
    Mail::assertNothingOutgoing();
});
