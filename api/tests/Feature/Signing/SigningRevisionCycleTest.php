<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Mail;
use Tests\Helpers\NativeSigningCancellation;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

/*
|--------------------------------------------------------------------------
| Sending a document back for correction
|--------------------------------------------------------------------------
|
| The most dangerous decision in the whole feature, because it is the one
| that looks most like approval. A manager who sends a document back has not
| agreed to anything — and if we record that as a completed step, the chain
| advances to the next signer with the objector's name against a document
| they explicitly rejected.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'signing.max_revision_cycles' => 3,
    ]);
    NativeSigningCancellation::advanceFixtureConfiguration();

    Mail::fake();

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace);
    $this->form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($this->form)->atOrder(1)
        ->create(['assigned_email' => 'manager@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);
    FormSigningStep::factory()->forForm($this->form)->atOrder(2)
        ->create(['assigned_email' => 'director@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);

    $this->submission = $this->form->submissions()->create([
        'data' => ['x' => 'y'],
        'status' => 'completed',
        'is_signed' => true,
    ]);

    $due = SigningFlowService::make()->initiate($this->submission, $this->form->fresh());
    $this->submission->refresh();

    $this->manager = $due[0];
    $this->managerToken = SigningFlowService::make()->issueTokenFor($this->manager);
    $this->form->refresh();
});

function sendBack(?string $comment = 'Please correct the amount')
{
    return test()->postJson(route('signing.submit', test()->managerToken), [
        'decision' => FormSubmissionParticipant::DECISION_CHANGES_REQUESTED,
        'comment' => $comment,
    ]);
}

function resumeFlow()
{
    return test()->postJson(route('open.forms.signing-flow.resume', [
        test()->form->id, test()->submission->id,
    ]), [
        'expected_form_revision' => test()->form->definition_revision,
        'expected_submission_revision' => test()->submission->submission_revision,
    ]);
}

it('does not treat sending back as approval', function () {
    sendBack()->assertOk()->assertJsonPath('state', 'changes_requested');

    $manager = $this->manager->fresh();

    // Recording this as completed would advance the document to the director
    // with the manager's name against text they explicitly rejected.
    expect($manager->status)->toBe(FormSubmissionParticipant::STATUS_CHANGES_REQUESTED)
        ->and($manager->decision)->toBe(FormSubmissionParticipant::DECISION_CHANGES_REQUESTED);
});

it('does not advance the chain to the next signer', function () {
    sendBack()->assertOk();

    $this->submission->refresh();

    expect($this->submission->routing_status)->toBe(FormSubmission::ROUTING_CHANGES_REQUESTED)
        ->and($this->submission->current_routing_order)->toBeNull();

    Mail::assertNotQueued(
        \App\Mail\Forms\SigningInvitationMail::class,
        fn ($mail) => $mail->hasTo('director@example.com')
    );
});

it('keeps the objection on the record', function () {
    sendBack('The amount is wrong')->assertOk();

    // Without the reason the owner has no idea what to fix, and the audit
    // trail cannot explain why the document went round twice.
    expect($this->manager->fresh()->decision_comment)->toBe('The amount is wrong');
});

it('revokes the other outstanding links, because the document is about to change', function () {
    sendBack()->assertOk();

    // A link to text that is about to be replaced is worse than no link: it
    // collects a real signature on the wrong version.
    $others = $this->submission->participants()
        ->where('id', '!=', $this->manager->id)
        ->whereNotNull('access_token_hash')
        ->count();

    expect($others)->toBe(0);
});

it('restarts the chain on a fresh revision once the owner has fixed it', function () {
    sendBack()->assertOk();
    $this->submission->refresh();

    resumeFlow()->assertOk()->assertJsonPath('restarted', true);

    $this->submission->refresh();

    expect($this->submission->revision)->toBe(1)
        ->and($this->submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($this->submission->current_routing_order)->toBe(1);

    Mail::assertQueued(
        \App\Mail\Forms\SigningInvitationMail::class,
        fn ($mail) => $mail->hasTo('manager@example.com')
    );
});

it('keeps the earlier round rather than erasing it', function () {
    sendBack()->assertOk();
    $this->submission->refresh();
    resumeFlow()->assertOk();

    $old = $this->submission->participants()->where('revision', 0)->get();
    $fresh = $this->submission->participants()->where('revision', 1)->get();

    // The fact that a manager objected to an earlier version is part of the
    // document's history and must survive the correction.
    expect($old)->toHaveCount(2)
        ->and($old->every(fn ($p) => $p->status === FormSubmissionParticipant::STATUS_SUPERSEDED))->toBeTrue()
        ->and($fresh)->toHaveCount(2);
});

it('kills the old links so a superseded version can never be signed', function () {
    sendBack()->assertOk();
    $this->submission->refresh();
    resumeFlow()->assertOk();

    expect(
        $this->submission->participants()
            ->where('revision', 0)
            ->whereNotNull('access_token_hash')
            ->count()
    )->toBe(0);
});

it('shows a stale link holder that the document moved on', function () {
    $directorBefore = $this->submission->participants()->where('routing_order', 2)->first();

    sendBack()->assertOk();
    $this->submission->refresh();
    resumeFlow()->assertOk();

    // Anyone still holding a link from the previous round gets an honest
    // explanation rather than "invalid link".
    $access = \App\Services\Signing\ParticipantAccessResolver::make()->resolve($this->managerToken);

    expect($access->state)->toBeIn(['superseded', 'invalid', 'expired'])
        ->and($directorBefore->fresh()->status)->toBe(FormSubmissionParticipant::STATUS_SUPERSEDED);
});

it('refuses to resume a document that is not waiting for changes', function () {
    resumeFlow()->assertStatus(409);
});

it('stops an endless send-back loop', function () {
    // Two parties bouncing a document at each other would generate a fresh
    // round of invitations every cycle, all sent from our domain.
    for ($cycle = 0; $cycle < 3; $cycle++) {
        $due = $this->submission->fresh()->participants()
            ->where('revision', $this->submission->fresh()->revision)
            ->where('routing_order', 1)
            ->first();

        $token = SigningFlowService::make()->issueTokenFor($due);

        $this->postJson(route('signing.submit', $token), [
            'decision' => FormSubmissionParticipant::DECISION_CHANGES_REQUESTED,
        ])->assertOk();

        $this->submission->refresh();
        $response = resumeFlow();

        if ($response->status() === 409) {
            expect($cycle)->toBeGreaterThan(0);

            return;
        }
    }

    $this->submission->refresh();
    expect(resumeFlow()->status())->toBe(409);
});

it('stores the signature rather than only the fact of it', function () {
    $signed = SigningFlowService::make()->issueTokenFor(
        $this->submission->participants()->where('routing_order', 1)->first()
    );

    $this->postJson(route('signing.submit', $signed), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,AAAA',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();

    // A row recording "signed" with no signature behind it is legally
    // worthless, and it still prints as a signature on the certificate.
    $participant = $this->submission->participants()->where('routing_order', 1)->first();

    expect($participant->signature)->toBe('data:image/png;base64,AAAA')
        ->and($participant->signature_kind)->toBe('drawn');
});

it('records a typed signature as typed, not as a drawing', function () {
    $signed = SigningFlowService::make()->issueTokenFor(
        $this->submission->participants()->where('routing_order', 1)->first()
    );

    $this->postJson(route('signing.submit', $signed), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'typed:Dana Cohen',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();

    // Someone signing with a keyboard or a screen reader produced this, and
    // the certificate should not imply they drew it.
    expect($this->submission->participants()->where('routing_order', 1)->first()->signature_kind)
        ->toBe('typed');
});

it('does not keep a signature next to a refusal', function () {
    $signed = SigningFlowService::make()->issueTokenFor(
        $this->submission->participants()->where('routing_order', 1)->first()
    );

    $this->postJson(route('signing.submit', $signed), [
        'decision' => FormSubmissionParticipant::DECISION_DECLINED,
        'comment' => 'No',
        'signature' => 'data:image/png;base64,AAAA',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();

    expect($this->submission->participants()->where('routing_order', 1)->first()->signature)
        ->toBeNull();
});

it('lets the owner cancel a chain that is paused for corrections', function () {
    sendBack()->assertOk();

    $this->actingAs($this->owner, 'api');

    // Refusing here would strand the document permanently: unable to be
    // edited, unable to be re-sent, unable to be abandoned.
    $this->postJson(route('open.forms.signing-flow.cancel', [
        $this->form->id, $this->submission->id,
    ]), [
        'expected_form_revision' => $this->form->definition_revision,
        'expected_submission_revision' => $this->submission->fresh()->submission_revision,
    ])->assertOk();

    expect($this->submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_CANCELLED);
});

it('lets the owner edit the document that was sent back to them', function () {
    sendBack()->assertOk();

    $this->actingAs($this->owner, 'api');

    // This state exists precisely so the owner can fix what was wrong.
    // Locking it here is what turned "send back" into a dead end.
    $this->putJson(route('open.forms.submissions.update', [
        $this->form->id, $this->submission->id,
    ]), [
        'x' => 'corrected',
        'expected_form_revision' => $this->form->definition_revision,
        'expected_submission_revision' => $this->submission->fresh()->submission_revision,
    ])->assertOk();
});

it('still refuses owner edits while the document is out for signature', function () {
    $this->actingAs($this->owner, 'api');

    $this->putJson(route('open.forms.submissions.update', [
        $this->form->id, $this->submission->id,
    ]), [
        'x' => 'meddling',
        'expected_form_revision' => $this->form->definition_revision,
        'expected_submission_revision' => $this->submission->submission_revision,
    ])->assertStatus(423);
});

it('does not half-destroy the chain when it cannot be sent out again', function () {
    sendBack()->assertOk();

    $this->form->signingSteps()->delete();

    $this->actingAs($this->owner, 'api');
    $this->postJson(route('open.forms.signing-flow.resume', [
        $this->form->id, $this->submission->id,
    ]), [
        'expected_form_revision' => $this->form->fresh()->definition_revision,
        'expected_submission_revision' => $this->submission->fresh()->submission_revision,
    ])->assertStatus(409);

    $submission = $this->submission->fresh();

    // Committing the destructive half would leave the document looking like an
    // ordinary unrouted submission, erasing the record of who approved what.
    expect($submission->routing_status)->toBe(FormSubmission::ROUTING_CHANGES_REQUESTED)
        ->and($submission->revision)->toBe(0)
        ->and($submission->participants()->where('revision', 0)->count())->toBe(2);
});
