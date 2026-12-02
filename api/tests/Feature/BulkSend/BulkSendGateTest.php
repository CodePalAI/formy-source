<?php

use App\Models\BulkSend;
use App\Models\Contact;
use App\Models\Forms\FormSigningStep;
use App\Services\BulkSend\BulkSendService;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Who may send in bulk, and what it takes to be ready
|--------------------------------------------------------------------------
|
| Bulk send shipped ungated. One click mails a document to an unbounded list
| from our domain, on every tier including free — which is both the most
| valuable thing in the product to give away and the easiest to abuse. These
| tests pin the gate.
|
| The second half is the one-click recipient step. Sign mode genuinely needs a
| signing step (without one there is nobody to address and nothing to sign),
| but making the owner hand-build an approval chain in the form editor to
| satisfy that is an implementation detail leaking into the workflow. The
| endpoint creates the single step the send actually requires — and, crucially,
| never touches a chain that already exists, because those encode who must
| countersign and silently replacing one would drop a legally required
| approver.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);

    Mail::fake();
});

function gateFixture(string $tier): array
{
    $user = $tier === 'free'
        ? test()->createUser()
        : test()->createUserOnTier($tier);

    test()->actingAsUser($user);

    $workspace = test()->createUserWorkspace($user);
    $form = test()->createForm($user, $workspace, [
        'visibility' => 'public',
        'properties' => [
            ['id' => 'email_field', 'type' => 'email', 'name' => 'Recipient'],
        ],
    ]);

    return [$user, $workspace, $form];
}

it('refuses a bulk send on the free tier', function () {
    [, $workspace, $form] = gateFixture('free');

    $this->postJson("/open/workspaces/{$workspace->id}/bulk-sends/estimate", [
        'form_id' => $form->id,
        'mode' => BulkSend::MODE_FILL,
    ])->assertStatus(403);
});

it('allows a bulk send from the lite tier upward', function () {
    // Lite is the entry paid tier, and this moved down to it deliberately: the
    // local incumbent ships bulk sending on its cheapest plan, and the cost
    // here is already bounded twice over by `signed_submissions_limit` and
    // `messaging_credits_per_month`. Free is still refused — that is where the
    // abuse risk in "one click mails an unbounded list from our domain" lives.
    [, $workspace, $form] = gateFixture('lite');

    $this->postJson("/open/workspaces/{$workspace->id}/bulk-sends/estimate", [
        'form_id' => $form->id,
        'mode' => BulkSend::MODE_FILL,
    ])->assertSuccessful();
});

it('allows a bulk send from the basic tier upward', function () {
    [, $workspace, $form] = gateFixture('basic');

    $this->postJson("/open/workspaces/{$workspace->id}/bulk-sends/estimate", [
        'form_id' => $form->id,
        'mode' => BulkSend::MODE_FILL,
    ])->assertSuccessful();
});

it('refuses to create a batch on a tier that may not send one', function () {
    // The gate has to sit on every door. Blocking only the estimate would
    // leave the expensive endpoint — the one that actually mails people —
    // wide open to anyone willing to skip the preview.
    [$user, $workspace, $form] = gateFixture('free');

    Contact::factory()->create([
        'workspace_id' => $workspace->id,
        'email' => 'someone@example.com',
    ]);

    $this->postJson("/open/workspaces/{$workspace->id}/bulk-sends", [
        'form_id' => $form->id,
        'mode' => BulkSend::MODE_FILL,
        'send_now' => true,
        'expected_form_revision' => $form->fresh()->definition_revision,
    ])->assertStatus(403);

    expect(BulkSend::where('workspace_id', $workspace->id)->count())->toBe(0);
});

it('makes a form ready to sign in one click', function () {
    // The complaint that started all this: eighteen recipients, all of them
    // reading "requires configuration", and the only way forward a trip to the
    // form builder to construct a signing round by hand.
    [, $workspace, $form] = gateFixture('pro');

    expect(BulkSendService::make()->estimate($form, 5, BulkSend::MODE_SIGN)['blockers'])
        ->toContain('no_recipient_step');

    $this->postJson("/open/workspaces/{$workspace->id}/bulk-sends/recipient-step", [
        'form_id' => $form->id,
        'expected_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $form->refresh();

    expect($form->signing_flow_enabled)->toBeTrue()
        ->and($form->signingSteps()->count())->toBe(1)
        ->and(BulkSendService::make()->estimate($form, 5, BulkSend::MODE_SIGN)['blockers'])
        ->toBe([]);
});

it('addresses the auto-created step to the recipient', function () {
    // The step exists so each recipient receives *their own* copy. Addressed
    // to a fixed email it would mail the whole batch to one person, and
    // addressed from a field it would depend on a field the sender may not
    // have.
    [, $workspace, $form] = gateFixture('pro');

    $this->postJson("/open/workspaces/{$workspace->id}/bulk-sends/recipient-step", [
        'form_id' => $form->id,
        'expected_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $step = $form->signingSteps()->first();

    expect($step->assignment_mode)->toBe(FormSigningStep::ASSIGNMENT_RECIPIENT)
        ->and($step->action)->toBe(FormSigningStep::ACTION_SIGN)
        ->and($step->assigned_email)->toBeNull()
        ->and($step->assigned_field_id)->toBeNull();
});

it('leaves an existing signing round alone', function () {
    // These chains routinely encode who must countersign. Replacing one with a
    // single self-sign step to make a bulk send convenient would quietly drop
    // a legally required approver, and nobody would notice until a dispute.
    [, $workspace, $form] = gateFixture('pro');

    $existing = FormSigningStep::factory()->forForm($form)->create([
        'action' => FormSigningStep::ACTION_APPROVE,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
        'assigned_email' => 'cfo@example.com',
        'assigned_field_id' => null,
    ]);
    $form->update(['signing_flow_enabled' => true]);

    $this->postJson("/open/workspaces/{$workspace->id}/bulk-sends/recipient-step", [
        'form_id' => $form->id,
        'expected_revision' => $form->definition_revision,
    ])->assertSuccessful();

    expect($form->signingSteps()->count())->toBe(1)
        ->and($form->signingSteps()->first()->id)->toBe($existing->id)
        ->and($form->signingSteps()->first()->assigned_email)->toBe('cfo@example.com');
});

it('mails each recipient their own copy through the auto-created step', function () {
    // End to end: the step the endpoint creates has to actually route, or the
    // "ready to send" it produces is a lie and the batch reports success while
    // mailing nobody — the original bug in a new costume.
    [$user, $workspace, $form] = gateFixture('pro');

    $this->postJson("/open/workspaces/{$workspace->id}/bulk-sends/recipient-step", [
        'form_id' => $form->id,
        'expected_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $contacts = collect(range(1, 3))->map(fn ($i) => Contact::factory()->create([
        'workspace_id' => $workspace->id,
        'email' => "signer{$i}@example.com",
    ]))->all();

    $bulk = BulkSendService::make()->dispatch($user, BulkSendService::make()->prepare(
        $reviewedForm = $form->fresh(),
        $contacts,
        null,
        $user,
        $reviewedForm->definition_revision,
        BulkSend::MODE_SIGN,
    ));

    expect($bulk->sent_count)->toBe(3)
        ->and($bulk->failed_count)->toBe(0);

    foreach ($contacts as $contact) {
        Mail::assertQueued(
            \App\Mail\Forms\SigningInvitationMail::class,
            fn ($mail) => $mail->hasTo($contact->email)
        );
    }
});
