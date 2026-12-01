<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\Signing\ParticipantAccessResolver;
use App\Services\Signing\ParticipantTokenSigner;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Attacking the participant endpoints
|--------------------------------------------------------------------------
|
| These endpoints are unauthenticated and hand over the contents of a legal
| document to whoever holds a token. The token is the entire credential, so
| everything an attacker might try against it belongs here.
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
        ->create(['assigned_email' => 'manager@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);
    FormSigningStep::factory()->forForm($this->form)->atOrder(2)
        ->create(['assigned_email' => 'director@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);

    $this->submission = $this->form->submissions()->create([
        'data' => ['secret' => 'commercially sensitive'],
        'status' => 'completed',
        'is_signed' => true,
    ]);

    $due = SigningFlowService::make()->initiate($this->submission, $this->form->fresh());
    $this->manager = $due[0];
    $this->token = SigningFlowService::make()->issueTokenFor($this->manager);

    $this->actingAsGuest();
});

it('refuses a token whose payload has been edited', function () {
    // Swapping the participant id inside the payload is the obvious attack:
    // read somebody else's document with your own valid-looking link.
    [$payload, $signature] = explode('.', $this->token);
    $decoded = json_decode(base64_decode(strtr($payload, '-_', '+/')), true);
    $decoded['pid'] = $decoded['pid'] + 1;

    $forged = rtrim(strtr(base64_encode(json_encode($decoded)), '+/', '-_'), '=') . '.' . $signature;

    $this->getJson(route('signing.show', $forged))->assertNotFound();
});

it('refuses a token signed with the wrong secret', function () {
    $foreign = new ParticipantTokenSigner('an-attackers-own-secret', 3600);
    $minted = $foreign->mint($this->manager->id, $this->submission->id, 0);

    $this->getJson(route('signing.show', $minted['token']))->assertNotFound();
});

it('refuses a token that is simply invented', function () {
    foreach (['', 'nonsense', 'a.b', str_repeat('x', 500)] as $rubbish) {
        $response = $this->getJson(route('signing.show', $rubbish === '' ? 'empty' : $rubbish));

        expect($response->status())->toBeIn([404, 400, 422]);
    }
});

it('will not let a spent link be replayed', function () {
    $this->postJson(route('signing.submit', $this->token), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
    ])->assertOk();

    // Anyone who later reads the mailbox, or the forwarded thread, must not
    // be able to act as the signer a second time.
    $this->postJson(route('signing.submit', $this->token), [
        'decision' => FormSubmissionParticipant::DECISION_DECLINED,
    ])->assertStatus(409);

    expect($this->manager->fresh()->decision)
        ->toBe(FormSubmissionParticipant::DECISION_APPROVED);
});

it('does not leak the document to somebody whose turn has not come', function () {
    $director = $this->submission->participants()->where('routing_order', 2)->first();
    $token = SigningFlowService::make()->issueTokenFor($director);

    $response = $this->getJson(route('signing.show', $token));

    // They hold a genuine link and get an honest screen telling them where
    // the document is — but not its contents. The text can still change
    // before it reaches them, the chain may be declined before it ever does,
    // and the owner may hand their step to somebody else entirely.
    $response->assertOk()->assertJsonPath('state', 'not_yet_their_turn');

    expect($response->json('document'))->toBeNull()
        ->and(json_encode($response->json()))->not->toContain('commercially sensitive');
});

it('never returns the stored token hash to anybody', function () {
    $response = $this->getJson(route('signing.show', $this->token))->assertOk();

    // Leaking the hash would let a holder of one response mint replay
    // attempts offline against it.
    expect(json_encode($response->json()))->not->toContain('access_token_hash');
});

it('does not expose other participants private details to a signer', function () {
    $body = json_encode($this->getJson(route('signing.show', $this->token))->assertOk()->json());

    // A supplier signing a contract has no business learning the internal
    // routing list, or the addresses of everyone else in the chain.
    expect($body)->not->toContain('director@example.com');
});

it('stops accepting decisions once the owner cancels', function () {
    SigningFlowService::make()->cancel($this->submission, FormSubmission::ROUTING_CANCELLED);

    $this->postJson(route('signing.submit', $this->token), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
    ])->assertStatus(409);

    expect($this->manager->fresh()->decision)->toBeNull();
});

it('refuses a decision it does not recognise', function () {
    $this->postJson(route('signing.submit', $this->token), [
        'decision' => 'approved_by_me_obviously',
    ])->assertStatus(422);
});

it('will not accept an unbounded signature payload', function () {
    // The endpoint is unauthenticated, so an unbounded body is a cheap way to
    // fill our storage from the outside.
    $this->postJson(route('signing.submit', $this->token), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => str_repeat('A', 600000),
    ])->assertStatus(422);
});

it('will not accept an unbounded comment', function () {
    $this->postJson(route('signing.submit', $this->token), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'comment' => str_repeat('A', 5000),
    ])->assertStatus(422);
});

it('treats a revoked link as revoked even when the HMAC is still good', function () {
    $this->manager->forceFill(['access_token_hash' => null])->save();

    $access = ParticipantAccessResolver::make()->resolve($this->token);

    // The signature still proves we issued it, but the grant is withdrawn.
    expect($access->isActionable())->toBeFalse();
});

it('does not let a participant token double as an identity token', function () {
    $identitySecret = hash('sha256', 'formy-signer-identity:' . config('app.key'));
    $identitySigner = new ParticipantTokenSigner($identitySecret, 3600);
    $minted = $identitySigner->mint($this->manager->id, $this->submission->id, 0);

    // The two secrets are deliberately distinct so a token minted for one
    // purpose can never be replayed against the other.
    $this->getJson(route('signing.show', $minted['token']))->assertNotFound();
});

it('does not let a replaced recipient read the document afterwards', function () {
    $removedLink = $this->token;

    // The owner performs the swap; the participant endpoints below are public
    // and do not care who else is authenticated.
    $this->actingAs($this->owner, 'api');

    $this->postJson(route('open.forms.signing-flow.reassign', [
        $this->form->id, $this->submission->id, $this->manager->id,
    ]), ['email' => 'replacement@example.com', 'expected_form_revision' => $this->form->definition_revision, 'expected_submission_revision' => $this->submission->submission_revision])->assertOk();

    // Immediately after the swap the old link is refused.
    $this->getJson(route('signing.show', $removedLink))->assertNotFound();

    // And it must still be refused once the replacement has acted — that is
    // the moment the stored hash is no longer the replacement's either, and
    // the removed person's link would otherwise start working again.
    $replacement = $this->submission->participants()->where('routing_order', 1)->first();
    $replacementToken = \App\Services\Signing\SigningFlowService::make()->issueTokenFor($replacement);

    $this->postJson(route('signing.submit', $replacementToken), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
    ])->assertOk();

    $response = $this->getJson(route('signing.show', $removedLink));

    expect($response->json('document'))->toBeNull()
        ->and(json_encode($response->json()))->not->toContain('commercially sensitive');
});

it('still shows a signer the document they actually signed', function () {
    $this->postJson(route('signing.submit', $this->token), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
    ])->assertOk();

    // They are entitled to see what they put their name to; the stored hash
    // is what lets us tell them apart from anyone else holding an old link.
    $this->getJson(route('signing.show', $this->token))
        ->assertOk()
        ->assertJsonPath('state', 'already_completed')
        ->assertJsonPath('document.answers.secret', 'commercially sensitive');
});

it('refuses a signature that is not actually an image or a typed name', function () {
    foreach ([
        'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+',
        'javascript:alert(1)',
        '<img src=x onerror=alert(1)>',
        'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    ] as $payload) {
        $this->postJson(route('signing.submit', $this->token), [
            'decision' => FormSubmissionParticipant::DECISION_APPROVED,
            'signature' => $payload,
        ])->assertStatus(422);
    }

    // SVG is a document format with its own script and external-reference
    // semantics; it is not something to accept from a participant and print
    // onto a certificate.
    expect($this->manager->fresh()->signature)->toBeNull();
});

it('accepts the signature its own pad produces', function () {
    $this->postJson(route('signing.submit', $this->token), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();

    expect($this->manager->fresh()->signature_kind)->toBe('drawn');
});

it('lets a copied recipient read the document but never act on it', function () {
    $ccStep = \App\Models\Forms\FormSigningStep::factory()->forForm($this->form)->atOrder(1)
        ->create(['assigned_email' => 'archive@example.com', 'action' => FormSigningStep::ACTION_CC]);

    $submission = $this->form->submissions()->create([
        'data' => ['secret' => 'commercially sensitive'],
        'status' => 'completed',
        'is_signed' => true,
    ]);
    SigningFlowService::make()->initiate($submission, $this->form->fresh());

    $cc = $submission->participants()->where('email', 'archive@example.com')->first();
    $token = SigningFlowService::make()->issueTokenFor($cc);

    expect($token)->not->toBeNull();

    // Being sent the document is the entire content of their step, so they
    // must be able to read it — and must be told plainly that it is a copy.
    // "Your signature is recorded" would be a false statement of legal fact
    // on a page they can screenshot.
    $this->getJson(route('signing.show', $token))
        ->assertOk()
        ->assertJsonPath('state', 'copy_only')
        ->assertJsonPath('document.answers.secret', 'commercially sensitive');

    // But they were never asked for anything, and must not be able to kill a
    // document they were only copied on.
    $this->postJson(route('signing.submit', $token), [
        'decision' => FormSubmissionParticipant::DECISION_DECLINED,
        'comment' => 'no',
    ])->assertStatus(409);

    expect($cc->fresh()->decision)->toBeNull()
        ->and($submission->fresh()->routing_status)->not->toBe(FormSubmission::ROUTING_DECLINED)
        ->and($ccStep->action)->toBe(FormSigningStep::ACTION_CC);
});

it('withholds the document from every state that must not see it', function () {
    $director = $this->submission->participants()->where('routing_order', 2)->first();
    $notYetTheirTurn = SigningFlowService::make()->issueTokenFor($director);

    // Their turn has not come: the text can still change, the chain may be
    // declined before it reaches them, and their step may be reassigned.
    $response = $this->getJson(route('signing.show', $notYetTheirTurn));
    expect($response->json('document'))->toBeNull();

    // A link we never issued gets nothing at all, not even a state we would
    // have to explain.
    $this->getJson(route('signing.show', 'not-a-real-token'))->assertNotFound();

    // And once the flow is cancelled, every link stops disclosing.
    SigningFlowService::make()->cancel($this->submission->fresh(), FormSubmission::ROUTING_CANCELLED);

    $after = $this->getJson(route('signing.show', $this->token));

    expect($after->json('document'))->toBeNull()
        ->and(json_encode($after->json()))->not->toContain('commercially sensitive');
});

it('refuses to sign a step that demands identity verification until it is done', function () {
    $step = $this->form->signingSteps()->where('routing_order', 1)->first();
    $step->update(['require_identity_verification' => true]);

    $submission = $this->form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $token = SigningFlowService::make()->issueTokenFor($due[0]);

    // A control the owner ticked that silently does nothing is worse than not
    // offering it: they believe a check is in force when it is not.
    $this->postJson(route('signing.submit', $token), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,iVBORw0KGgo=',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertStatus(422);

    expect($due[0]->fresh()->decision)->toBeNull();
});

it('sends the code to the address on file, never one the caller supplies', function () {
    Mail::fake();

    $step = $this->form->signingSteps()->where('routing_order', 1)->first();
    $step->update(['require_identity_verification' => true]);

    $submission = $this->form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $token = SigningFlowService::make()->issueTokenFor($due[0]);

    // Letting a caller nominate the address would turn an identity check into
    // a way of redirecting the proof to somewhere they already control.
    $response = $this->postJson(route('signing.verify.request', $token), [
        'email' => 'attacker@example.com',
    ])->assertOk();

    expect($response->json('email_hint'))->toContain('@example.com')
        ->and($response->json('email_hint'))->not->toContain('attacker');

    Mail::assertSent(\App\Mail\Forms\SignerIdentityCodeMail::class, fn ($mail) => $mail->hasTo($due[0]->email));
    Mail::assertNotSent(\App\Mail\Forms\SignerIdentityCodeMail::class, fn ($mail) => $mail->hasTo('attacker@example.com'));
});

it('lets a verified signer through', function () {
    $step = $this->form->signingSteps()->where('routing_order', 1)->first();
    $step->update(['require_identity_verification' => true]);

    $submission = $this->form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $token = SigningFlowService::make()->issueTokenFor($due[0]);

    $due[0]->forceFill([
        'meta' => array_merge($due[0]->meta ?? [], ['identity_verified_at' => now()->toIso8601String()]),
    ])->save();

    $this->postJson(route('signing.submit', $token), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,iVBORw0KGgo=',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();
});

it('rejects a wrong code', function () {
    $step = $this->form->signingSteps()->where('routing_order', 1)->first();
    $step->update(['require_identity_verification' => true]);

    $submission = $this->form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $token = SigningFlowService::make()->issueTokenFor($due[0]);

    $this->postJson(route('signing.verify.request', $token))->assertOk();

    $this->postJson(route('signing.verify.confirm', $token), ['code' => '000000'])
        ->assertStatus(422);

    expect($due[0]->fresh()->meta['identity_verified_at'] ?? null)->toBeNull();
});

it('does not demand verification from a step that never asked for it', function () {
    $submission = $this->form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $token = SigningFlowService::make()->issueTokenFor($due[0]);

    // The overwhelming majority of chains do not use this, and it must stay
    // out of their way entirely.
    $this->postJson(route('signing.verify.request', $token))->assertStatus(422);

    $this->postJson(route('signing.submit', $token), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,iVBORw0KGgo=',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();
});
