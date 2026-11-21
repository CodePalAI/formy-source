<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\Signing\ParticipantAccess;
use App\Services\Signing\ParticipantAccessResolver;
use App\Services\Signing\ParticipantTokenSigner;
use App\Services\Signing\SigningFlowService;

/*
|--------------------------------------------------------------------------
| Signing link authorisation
|--------------------------------------------------------------------------
|
| The token is the only credential in this feature — participants have no
| account, no password and no session. Everything below is either "can a
| stranger get in" or "does a legitimate recipient get told the truth about
| why they cannot act". Both matter: the first is a breach, the second is the
| difference between a product that feels considered and one that answers
| every situation with "invalid link".
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace);
    $this->form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($this->form)->atOrder(1)
        ->create(['assigned_email' => 'manager@example.com']);
    FormSigningStep::factory()->forForm($this->form)->atOrder(2)
        ->create(['assigned_email' => 'director@example.com']);

    $this->submission = $this->form->submissions()->create([
        'data' => ['q' => 'answer'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
    ]);

    $due = SigningFlowService::make()->initiate($this->submission, $this->form->fresh());

    $this->manager = $due[0];
    $this->managerToken = SigningFlowService::make()->issueTokenFor($this->manager);

    $this->director = $this->submission->participants()->where('routing_order', 2)->first();

    $this->resolver = ParticipantAccessResolver::make();
});

/*
| Keeping strangers out
*/

it('lets the invited signer in', function () {
    $access = $this->resolver->resolve($this->managerToken);

    expect($access->state)->toBe(ParticipantAccess::STATE_ACTIONABLE)
        ->and($access->participant->id)->toBe($this->manager->id)
        ->and($access->isActionable())->toBeTrue();
});

it('turns away a forged token', function () {
    expect($this->resolver->resolve('not.atoken')->state)
        ->toBe(ParticipantAccess::STATE_INVALID);
});

it('turns away a token whose payload was edited', function () {
    [$payload, $signature] = explode('.', $this->managerToken);
    $decoded = json_decode(base64_decode(strtr($payload, '-_', '+/')), true);
    $decoded['pid'] = $this->director->id;
    $tampered = rtrim(strtr(base64_encode(json_encode($decoded)), '+/', '-_'), '=');

    expect($this->resolver->resolve("$tampered.$signature")->state)
        ->toBe(ParticipantAccess::STATE_INVALID);
});

it('turns away a well-formed token for a participant that no longer exists', function () {
    $id = $this->manager->id;
    $this->manager->delete();

    expect($this->resolver->resolve($this->managerToken)->state)
        ->toBe(ParticipantAccess::STATE_INVALID)
        ->and(FormSubmissionParticipant::find($id))->toBeNull();
});

it('turns away a revoked link even though its signature still verifies', function () {
    // This is the whole reason we store a hash rather than trusting the
    // signature alone: a signature is a bearer credential valid until it
    // expires, so cancelling a flow could not otherwise kill live links.
    $this->manager->update(['access_token_hash' => null]);

    expect($this->resolver->resolve($this->managerToken)->state)
        ->toBe(ParticipantAccess::STATE_INVALID);
});

it('does not let one signer act as another', function () {
    $stolen = ParticipantTokenSigner::fromConfig()->mint(
        $this->director->id,
        $this->submission->id,
        $this->director->revision,
    );
    $this->director->update(['access_token_hash' => $stolen['hash']]);

    $access = $this->resolver->resolve($stolen['token']);

    expect($access->participant->id)->toBe($this->director->id)
        ->and($access->participant->id)->not->toBe($this->manager->id);
});

it('does not let a link be replayed against a different submission', function () {
    $other = $this->form->submissions()->create([
        'data' => ['q' => 'different'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
    ]);

    $this->manager->update(['form_submission_id' => $other->id]);

    expect($this->resolver->resolve($this->managerToken)->state)
        ->toBe(ParticipantAccess::STATE_INVALID);
});

/*
| Telling legitimate recipients the truth
*/

it('tells an expired link it is expired, not fake', function () {
    // "Invalid link" here reads as an accusation to someone who did nothing
    // wrong, and hides the fact that the owner can simply resend.
    $this->travel(15)->days();

    expect($this->resolver->resolve($this->managerToken)->state)
        ->toBe(ParticipantAccess::STATE_EXPIRED);
});

it('tells a signer whose deadline passed that it expired', function () {
    $this->manager->update(['token_expires_at' => now()->subMinute()]);

    expect($this->resolver->resolve($this->managerToken)->state)
        ->toBe(ParticipantAccess::STATE_EXPIRED);
});

it('shows a signer who already signed their receipt, not an error', function () {
    $this->manager->update([
        'status' => FormSubmissionParticipant::STATUS_COMPLETED,
        'completed_at' => now(),
    ]);

    $access = $this->resolver->resolve($this->managerToken);

    expect($access->state)->toBe(ParticipantAccess::STATE_ALREADY_COMPLETED)
        ->and($access->mayReadDocument())->toBeTrue();
});

it('tells a signer the chain has not reached them yet', function () {
    $directorToken = ParticipantTokenSigner::fromConfig()->mint(
        $this->director->id,
        $this->submission->id,
        $this->director->revision,
    );
    $this->director->update(['access_token_hash' => $directorToken['hash']]);

    expect($this->resolver->resolve($directorToken['token'])->state)
        ->toBe(ParticipantAccess::STATE_NOT_YET_THEIR_TURN);
});

it('tells everyone the owner cancelled the round-trip', function () {
    // cancel() revokes tokens, so the link is genuinely dead — but a signer
    // holding a cancelled link deserves to know it was called off rather than
    // believing they were sent something broken.
    $this->submission->update(['routing_status' => FormSubmission::ROUTING_CANCELLED]);

    expect($this->resolver->resolve($this->managerToken)->state)
        ->toBe(ParticipantAccess::STATE_CANCELLED);
});

it('tells a signer someone else declined', function () {
    $this->submission->update(['routing_status' => FormSubmission::ROUTING_DECLINED]);

    expect($this->resolver->resolve($this->managerToken)->state)
        ->toBe(ParticipantAccess::STATE_DECLINED);
});

it('tells a signer the document went back for corrections', function () {
    $this->submission->update(['routing_status' => FormSubmission::ROUTING_CHANGES_REQUESTED]);

    expect($this->resolver->resolve($this->managerToken)->state)
        ->toBe(ParticipantAccess::STATE_SUPERSEDED);
});

it('tells a signer their pass was superseded by a newer one', function () {
    $this->submission->update(['revision' => 1]);

    expect($this->resolver->resolve($this->managerToken)->state)
        ->toBe(ParticipantAccess::STATE_SUPERSEDED);
});

it('tells a late signer the flow already finished', function () {
    $this->submission->update([
        'routing_status' => FormSubmission::ROUTING_COMPLETED,
        'current_routing_order' => null,
    ]);

    expect($this->resolver->resolve($this->managerToken)->state)
        ->toBe(ParticipantAccess::STATE_FLOW_COMPLETED);
});

it('never reveals the document to a holder of a dead link', function () {
    $this->manager->update(['access_token_hash' => null]);

    $access = $this->resolver->resolve($this->managerToken);

    expect($access->mayReadDocument())->toBeFalse()
        ->and($access->participant)->toBeNull()
        ->and($access->submission)->toBeNull();
});
