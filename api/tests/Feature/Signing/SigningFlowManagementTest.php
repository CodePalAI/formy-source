<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Forms\SigningReminderPublication;
use App\Jobs\Signing\PublishSigningReminder;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\NativeSigningCancellation;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

/*
|--------------------------------------------------------------------------
| What an owner may do to a running chain
|--------------------------------------------------------------------------
|
| Without these the dashboard is only a window: the owner watches a document
| sit with a manager who has left the company and can do nothing. But every
| action here touches a live legal document, so the guards matter more than
| the features — rewriting a decision somebody already made is forgery, not
| administration.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'mail.default' => 'smtp',
        'mail.mailers.smtp.host' => 'smtp.example.test',
    ]);
    NativeSigningCancellation::advanceFixtureConfiguration();

    Mail::fake();
    Queue::fake([PublishSigningReminder::class]);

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

    SigningFlowService::make()->initiate($this->submission, $this->form->fresh());
    $this->submission->refresh();
    $this->form->refresh();

    $this->manager = $this->submission->participants()->where('routing_order', 1)->first();
    $this->director = $this->submission->participants()->where('routing_order', 2)->first();
});

function remind()
{
    return test()->postJson(route('open.forms.signing-flow.remind', [
        test()->form->id, test()->submission->id,
    ]), [
        'expected_form_revision' => test()->form->definition_revision,
        'expected_submission_revision' => test()->submission->submission_revision,
    ]);
}

function cancelFlow()
{
    return test()->postJson(route('open.forms.signing-flow.cancel', [
        test()->form->id, test()->submission->id,
    ]), [
        'expected_form_revision' => test()->form->definition_revision,
        'expected_submission_revision' => test()->submission->submission_revision,
    ]);
}

function reassign(int $participantId, array $payload)
{
    return test()->postJson(route('open.forms.signing-flow.reassign', [
        test()->form->id, test()->submission->id, $participantId,
    ]), [
        ...$payload,
        'expected_form_revision' => test()->form->definition_revision,
        'expected_submission_revision' => test()->submission->submission_revision,
    ]);
}

it('nudges whoever the chain is waiting on', function () {
    remind()->assertOk()->assertJsonPath('reminded', 1);

    $publication = SigningReminderPublication::where('submission_id', $this->submission->id)->sole();
    expect($publication->participant_id)->toBe($this->manager->id)
        ->and($publication->state)->toBe(SigningReminderPublication::PENDING)
        ->and($publication->envelope['email'])->toBe('manager@example.com');
    Queue::assertPushed(PublishSigningReminder::class, fn ($job) => $job->publicationUuid === $publication->uuid);

    expect($this->manager->fresh()->last_reminded_at)->not->toBeNull();
});

it('does not nudge people further down the chain', function () {
    remind()->assertOk();

    // The director has not been asked yet. Reminding them about a document
    // they cannot act on teaches them to ignore our email.
    Mail::assertNotQueued(\App\Mail\Forms\SigningInvitationMail::class, fn ($mail) => $mail->hasTo('director@example.com'));
    expect(SigningReminderPublication::where('participant_id', $this->director->id)->exists())->toBeFalse();
});

it('gives a reminder a fresh link so an expired chain can be rescued', function () {
    $staleHash = $this->manager->access_token_hash;

    $this->travel(20)->days();
    remind()->assertOk();

    // A reminder is most needed exactly when the original link has already
    // expired, so resending the dead one would be useless.
    $refreshed = $this->manager->fresh();

    expect($refreshed->access_token_hash)->not->toBe($staleHash)
        ->and($refreshed->token_expires_at->isAfter(now()))->toBeTrue();
});

it('refuses to remind on a chain that is not running', function () {
    cancelFlow()->assertOk();
    $this->submission->refresh();

    remind()->assertStatus(409);
});

it('kills every outstanding link when the owner cancels', function () {
    cancelFlow()->assertOk();

    $this->submission->refresh();

    // Leaving live links to a withdrawn document is worse than the original
    // mistake that prompted the cancellation.
    expect($this->submission->routing_status)->toBe(FormSubmission::ROUTING_CANCELLED)
        ->and($this->submission->participants()->whereNotNull('access_token_hash')->count())->toBe(0);
});

it('lets the owner redirect a step nobody has acted on', function () {
    reassign($this->manager->id, ['email' => 'newmanager@example.com', 'name' => 'Noa'])
        ->assertOk()
        ->assertJsonPath('notified', true);

    $refreshed = $this->manager->fresh();

    expect($refreshed->email)->toBe('newmanager@example.com')
        ->and($refreshed->name)->toBe('Noa');

    Mail::assertQueued(\App\Mail\Forms\SigningInvitationMail::class, fn ($mail) => $mail->hasTo('newmanager@example.com'));
});

it('kills the replaced person link so they cannot sign anyway', function () {
    $originalHash = $this->manager->access_token_hash;

    reassign($this->manager->id, ['email' => 'newmanager@example.com'])->assertOk();

    expect($this->manager->fresh()->access_token_hash)->not->toBe($originalHash);
});

it('does not email a reassigned person whose turn has not come', function () {
    reassign($this->director->id, ['email' => 'newdirector@example.com'])
        ->assertOk()
        ->assertJsonPath('notified', false);

    // They will be invited when the chain reaches them, exactly like anyone
    // else at that position.
    Mail::assertNotQueued(\App\Mail\Forms\SigningInvitationMail::class, fn ($mail) => $mail->hasTo('newdirector@example.com'));
});

it('refuses to reassign somebody who already decided', function () {
    $this->manager->forceFill([
        'status' => FormSubmissionParticipant::STATUS_COMPLETED,
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'completed_at' => now(),
    ])->save();

    // Reattributing a decision to someone who never made it is forgery.
    reassign($this->manager->id, ['email' => 'someone@example.com'])->assertStatus(409);
});

it('refuses a reassignment to something that is not an email', function () {
    reassign($this->manager->id, ['email' => 'not-an-email'])
        ->assertStatus(422)
        ->assertJsonValidationErrors('email');
});

it('refuses a stranger managing somebody elses chain', function () {
    $stranger = $this->createUser();
    $this->actingAs($stranger, 'api');

    remind()->assertForbidden();
    cancelFlow()->assertForbidden();
    reassign($this->manager->id, ['email' => 'x@example.com'])->assertForbidden();
});

it('shows the whole chain on the submission payload', function () {
    // The customer's hard requirement: full visibility of where each document
    // stands, from the dashboard, without opening an email.
    $response = $this->getJson(route('open.forms.submissions.index', $this->form->id))->assertOk();

    $signing = $response->json('data.0.signing');

    expect($signing['status'])->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($signing['current_routing_order'])->toBe(1)
        ->and($signing['participants'])->toHaveCount(2)
        ->and($signing['participants'][0]['email'])->toBe('manager@example.com')
        ->and($signing['participants'][0]['action'])->toBe(FormSigningStep::ACTION_APPROVE)
        ->and($signing['participants'][1]['status'])->toBe(FormSubmissionParticipant::STATUS_PENDING);
});

it('leaves ordinary submissions without a signing block', function () {
    $plain = $this->createForm($this->owner, $this->workspace);
    $plain->submissions()->create(['data' => ['a' => 'b'], 'status' => 'completed']);

    $response = $this->getJson(route('open.forms.submissions.index', $plain->id))->assertOk();

    expect($response->json('data.0.signing'))->toBeNull();
});

it('puts the whole approval chain on the completion certificate', function () {
    $this->manager->forceFill([
        'status' => FormSubmissionParticipant::STATUS_COMPLETED,
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'completed_at' => now(),
        'decision_comment' => 'Approved subject to budget',
        'meta' => ['decided_ip' => '198.51.100.4'],
    ])->save();

    $renderer = app(\App\Services\Pdf\SubmissionPdfRenderer::class);
    $method = new ReflectionMethod($renderer, 'buildParticipantEvidence');
    $method->setAccessible(true);

    $chain = $method->invoke($renderer, $this->submission->fresh());

    // A certificate naming only the first signer omits the managers whose
    // approval is the reason the document took effect — exactly what a
    // dispute turns on.
    expect($chain)->toHaveCount(1)
        ->and($chain[0]['email'])->toBe('manager@example.com')
        ->and($chain[0]['decision'])->toBe(FormSubmissionParticipant::DECISION_APPROVED)
        ->and($chain[0]['comment'])->toBe('Approved subject to budget')
        ->and($chain[0]['ip_address'])->toBe('198.51.100.4');
});

it('keeps people who never answered off the certificate', function () {
    $this->manager->forceFill([
        'status' => FormSubmissionParticipant::STATUS_COMPLETED,
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'completed_at' => now(),
    ])->save();

    $renderer = app(\App\Services\Pdf\SubmissionPdfRenderer::class);
    $method = new ReflectionMethod($renderer, 'buildParticipantEvidence');
    $method->setAccessible(true);

    $chain = $method->invoke($renderer, $this->submission->fresh());

    // The director was invited but never replied. Listing them beside someone
    // who approved would read as though they took part.
    expect($chain)->toHaveCount(1);
});

it('prints nothing at all for an unrouted submission', function () {
    $plain = $this->createForm($this->owner, $this->workspace);
    $submission = $plain->submissions()->create(['data' => ['a' => 'b'], 'status' => 'completed']);

    $renderer = app(\App\Services\Pdf\SubmissionPdfRenderer::class);
    $method = new ReflectionMethod($renderer, 'buildParticipantEvidence');
    $method->setAccessible(true);

    expect($method->invoke($renderer, $submission))->toBeNull();
});

it('keeps a copy-only recipient off the certificate', function () {
    $ccStep = \App\Models\Forms\FormSigningStep::factory()->forForm($this->form)->atOrder(3)
        ->create(['assigned_email' => 'archive@example.com', 'action' => FormSigningStep::ACTION_CC]);

    $submission = $this->form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);
    SigningFlowService::make()->initiate($submission, $this->form->fresh());

    $manager = $submission->participants()->where('routing_order', 1)->first();
    $manager->forceFill([
        'status' => FormSubmissionParticipant::STATUS_COMPLETED,
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'completed_at' => now(),
    ])->save();

    $renderer = app(\App\Services\Pdf\SubmissionPdfRenderer::class);
    $method = new ReflectionMethod($renderer, 'buildParticipantEvidence');
    $method->setAccessible(true);

    $emails = array_column($method->invoke($renderer, $submission->fresh()) ?? [], 'email');

    // A cc recipient is complete the moment they are created, because the
    // chain never waits for them. Printing them as a party to the document
    // would state that they agreed to something they were only shown.
    expect($emails)->toContain('manager@example.com')
        ->and($emails)->not->toContain('archive@example.com')
        ->and($ccStep->action)->toBe(FormSigningStep::ACTION_CC);
});

it('prepares a recoverable reminder when rescuing an expired step', function () {
    $this->manager->forceFill([
        'status' => FormSubmissionParticipant::STATUS_EXPIRED,
        'access_token_hash' => null,
    ])->save();

    remind()->assertOk()->assertJsonPath('reminded', 1)
        ->assertJsonPath('data.submission_revision', $this->submission->submission_revision + 1);

    $publication = SigningReminderPublication::where('submission_id', $this->submission->id)->sole();
    $manager = $this->manager->fresh();
    expect($publication->state)->toBe(SigningReminderPublication::PENDING)
        ->and($publication->participant_id)->toBe($manager->id)
        ->and($publication->envelope['email'])->toBe('manager@example.com')
        ->and($publication->token_hash)->toBe($manager->access_token_hash)
        ->and($manager->status)->toBe(FormSubmissionParticipant::STATUS_NOTIFIED)
        ->and($manager->token_expires_at->isAfter(now()))->toBeTrue();
    Queue::assertPushed(PublishSigningReminder::class, fn ($job) => $job->publicationUuid === $publication->uuid);

    expect($manager->access_token_hash)->not->toBeNull();
});

it('rescues a bounced step, which is the reason that state exists', function () {
    $this->manager->forceFill(['status' => FormSubmissionParticipant::STATUS_BOUNCED])->save();

    reassign($this->manager->id, ['email' => 'correct@example.com'])->assertOk();

    Mail::assertQueued(
        \App\Mail\Forms\SigningInvitationMail::class,
        fn ($mail) => $mail->hasTo('correct@example.com')
    );
});

it('refuses to reassign a step on a chain that is already dead', function () {
    cancelFlow()->assertOk();
    $this->submission->refresh();

    // The natural repair gesture on a cancelled document would otherwise put
    // a released participant back to pending, re-reserving a signature that
    // can never be collected and that nothing is left to release.
    reassign($this->director->id, ['email' => 'someone@example.com'])->assertStatus(409);

    expect($this->director->fresh()->status)
        ->toBe(FormSubmissionParticipant::STATUS_EXPIRED);
});

it('hands back the credit of somebody who only asked for corrections', function () {
    $signStep = \App\Models\Forms\FormSigningStep::factory()->forForm($this->form)->atOrder(1)
        ->create(['assigned_email' => 'signer@example.com', 'action' => FormSigningStep::ACTION_SIGN]);

    $submission = $this->form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);
    SigningFlowService::make()->initiate($submission, $this->form->fresh());

    $signer = $submission->participants()->where('form_signing_step_id', $signStep->id)->first();
    $signer->forceFill([
        'status' => FormSubmissionParticipant::STATUS_CHANGES_REQUESTED,
        'decision' => FormSubmissionParticipant::DECISION_CHANGES_REQUESTED,
        'completed_at' => now(),
    ])->save();
    $submission->forceFill(['routing_status' => FormSubmission::ROUTING_CHANGES_REQUESTED])->save();

    SigningFlowService::make()->cancel($submission->fresh(), FormSubmission::ROUTING_CANCELLED);

    // They never signed anything. Abandoning the document has to give their
    // credit back, exactly as it does for someone who declined.
    expect($submission->participants()->consumingQuota()->where('id', $signer->id)->count())->toBe(0);
});

it('does not carry one persons identity check over to their replacement', function () {
    $this->manager->forceFill([
        'meta' => array_merge($this->manager->meta ?? [], [
            'requires_identity_verification' => true,
            'identity_verified_at' => now()->toIso8601String(),
            'identity_method' => 'email_otp',
        ]),
    ])->save();

    reassign($this->manager->id, ['email' => 'replacement@example.com'])->assertOk();

    $meta = $this->manager->fresh()->meta;

    // The check belonged to the person being replaced. Carried over, somebody
    // who never proved control of anything would sign against a row still
    // claiming their address had been verified.
    expect($meta['identity_verified_at'] ?? null)->toBeNull()
        ->and($meta['identity_method'] ?? null)->toBeNull()
        ->and($meta['requires_identity_verification'])->toBeTrue();
});

it('requires both reviewed bases before changing or notifying a running chain', function () {
    $route = route('open.forms.signing-flow.cancel', [$this->form->id, $this->submission->id]);
    $this->postJson($route)->assertStatus(428);
    $this->postJson($route, ['expected_form_revision' => $this->form->definition_revision])->assertStatus(428);
    $this->postJson($route, [
        'expected_form_revision' => $this->form->definition_revision,
        'expected_submission_revision' => $this->submission->submission_revision + 1,
    ])->assertStatus(412);
    expect($this->submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS);
    Mail::assertNothingQueued();
});

it('advances recipient identity changes but does not replay an unchanged reassignment', function () {
    $before = $this->submission->submission_revision;
    reassign($this->manager->id, ['email' => $this->manager->email])
        ->assertOk()->assertJsonPath('unchanged', true)
        ->assertJsonPath('data.submission_revision', $before);
    Mail::assertNothingQueued();
    reassign($this->manager->id, ['email' => 'new@example.test'])
        ->assertOk()->assertJsonPath('data.submission_revision', $before + 1);
    reassign($this->manager->id, ['email' => 'different@example.test'])->assertStatus(412);
    expect($this->manager->fresh()->email)->toBe('new@example.test');
    Mail::assertQueuedCount(1);
});

it('does not call a token refresh or delivery observation a document amendment', function () {
    $before = $this->submission->submission_revision;
    remind()->assertOk()->assertJsonPath('data.submission_revision', $before);
    expect($this->submission->fresh()->submission_revision)->toBe($before);
    $this->manager->refresh()->forceFill(['status' => FormSubmissionParticipant::STATUS_EXPIRED])->save();
    $this->travel(16)->minutes();
    remind()->assertOk()->assertJsonPath('data.submission_revision', $before + 1);
});
