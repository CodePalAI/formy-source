<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| The participant endpoints
|--------------------------------------------------------------------------
|
| Unauthenticated, reached from an email link, used once by someone who has
| never heard of us. The tests below are in two groups: what a stranger can
| get out of the endpoint, and whether a genuine two-manager round-trip
| actually completes and stops when it should.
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
        'data' => ['q' => 'the answer'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
    ]);

    $due = SigningFlowService::make()->initiate($this->submission, $this->form->fresh());
    $this->manager = $due[0];
    $this->managerToken = SigningFlowService::make()->issueTokenFor($this->manager);

    $this->actingAsGuest();
});

function directorToken(): string
{
    $director = test()->submission->participants()->where('routing_order', 2)->first();
    $minted = \App\Services\Signing\ParticipantTokenSigner::fromConfig()->mint(
        $director->id,
        test()->submission->id,
        $director->revision,
    );
    $director->update(['access_token_hash' => $minted['hash']]);

    return $minted['token'];
}

/*
| Reading the document
*/

it('shows the invited signer the document they were asked to sign', function () {
    $this->getJson(route('signing.show', $this->managerToken))
        ->assertOk()
        ->assertJsonPath('state', 'actionable')
        ->assertJsonPath('document.answers.q', 'the answer');
});

it('renders authenticated frozen title and field wording after live form edits', function () {
    Mail::fake();
    $this->form->update([
        'title' => 'Original agreement',
        'properties' => [['id' => 'q', 'type' => 'text', 'name' => 'Original question']],
    ]);
    $submission = $this->form->submissions()->create([
        'data' => ['q' => 'Frozen answer'], 'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $participant = SigningFlowService::make()->initiate($submission, $this->form->fresh())[0];
    $token = SigningFlowService::make()->issueTokenFor($participant);
    $this->form->update([
        'title' => 'Later agreement',
        'properties' => [['id' => 'q', 'type' => 'text', 'name' => 'Later question']],
    ]);
    $meta = $participant->meta;
    $meta['snapshot_fields'][0]['label'] = 'Unauthenticated replacement label';
    $participant->update(['meta' => $meta]);

    $this->getJson(route('signing.show', $token))
        ->assertOk()
        ->assertJsonPath('document.form_title', 'Original agreement')
        ->assertJsonPath('document.fields.0.label', 'Original question')
        ->assertJsonPath('document.fields.0.value', 'Frozen answer');
    $this->postJson(route('signing.submit', $token), [
        'decision' => 'approved', 'signature' => 'typed:Dana',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertSuccessful();
});

it('rejects reading and signing a modified or removed required form snapshot', function (string $change) {
    $meta = $this->submission->fresh()->meta;
    if ($change === 'remove') {
        unset($meta['signing_form_snapshots']);
    } elseif ($change === 'answers') {
        $meta['signing_form_snapshots']['0']['answers_sha256'] = str_repeat('0', 64);
    } else {
        $meta['signing_form_snapshots']['0']['form']['title'] = 'Altered wording';
    }
    $this->submission->update(['meta' => $meta]);

    $this->getJson(route('signing.show', $this->managerToken))
        ->assertStatus(409)->assertJsonMissingPath('document');
    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => 'approved', 'signature' => 'typed:Dana',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertStatus(409);
    expect($this->manager->fresh()->signature)->toBeNull()
        ->and($this->manager->fresh()->first_viewed_at)->toBeNull();
})->with(['wording', 'answers', 'remove']);

it('checks live declared purpose before using a previously allowed frozen form', function () {
    \Illuminate\Support\Facades\DB::table('forms')->where('id', $this->form->id)
        ->update(['signing_document_type' => 'will']);
    $this->getJson(route('signing.show', $this->managerToken))
        ->assertUnprocessable()->assertJsonValidationErrors('signing_document_type');
});

it('retains the prior display fallback for legacy participants without snapshot requirements', function () {
    $this->submission->update(['meta' => []]);
    $meta = $this->manager->meta;
    unset($meta['requires_form_snapshot']);
    $this->manager->update(['meta' => $meta]);
    $this->form->update(['title' => 'Legacy live title']);

    $this->getJson(route('signing.show', $this->managerToken))
        ->assertOk()->assertJsonPath('document.form_title', 'Legacy live title');
});

it('exposes only a parent-form journey proof after successful signing access', function () {
    config(['journey.enabled' => true, 'journey.public_enabled' => true]);
    $response = $this->getJson(route('signing.show', $this->managerToken))->assertOk();
    $proof = $response->json('journey_context');
    expect($proof)->toBeString()->not->toContain($this->managerToken, 'manager@example.com');
    $form = app(\App\Service\Journey\JourneyFormProof::class)->verify($proof, 'signing', null);
    expect($form->id)->toBe($this->form->id);
    $this->getJson(route('signing.show', 'invalid'))->assertNotFound()->assertJsonMissingPath('journey_context');
    $this->form->update(['privacy_preset' => 'protected']);
    $this->getJson(route('signing.show', $this->managerToken))->assertOk()->assertJsonPath('journey_context', null);
});

it('keeps field types with the pinned document snapshot', function () {
    $this->form->update([
        'properties' => [
            ['id' => 'name', 'type' => 'text', 'name' => 'Full name'],
            ['id' => 'photo', 'type' => 'files', 'name' => 'Supporting photo'],
            ['id' => 'signature', 'type' => 'signature', 'name' => 'Respondent signature'],
        ],
    ]);
    $submission = $this->form->submissions()->create([
        'data' => [
            'name' => 'Ada Lovelace',
            'photo' => ['evidence.png'],
            'signature' => 'sign_123.png',
        ],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $token = SigningFlowService::make()->issueTokenFor($due[0]);

    $this->getJson(route('signing.show', $token))
        ->assertOk()
        ->assertJsonPath('document.fields.0.type', 'text')
        ->assertJsonPath('document.fields.1.type', 'files')
        ->assertJsonPath('document.fields.2.type', 'signature');
});

it('never shows a signer the file a signature was stored under', function () {
    // A filename tells a manager nothing about the document and reads as a
    // broken field where the signature should be. What matters to them is
    // that it was signed at all.
    $this->form->update([
        'properties' => [['id' => 'signature', 'type' => 'signature', 'name' => 'Signature']],
    ]);
    $submission = $this->form->submissions()->create([
        'data' => ['signature' => 'sign_48d3475e-f6d8.png'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $token = SigningFlowService::make()->issueTokenFor($due[0]);

    $response = $this->getJson(route('signing.show', $token))->assertOk();

    expect($response->json('document.fields.0.signed'))->toBeTrue()
        ->and($response->json('document.fields.0.value'))->toBeNull()
        ->and(json_encode($response->json('document')))->not->toContain('sign_48d3475e-f6d8.png');
});

it('hands attachments to a signer as signed links rather than storage paths', function () {
    // An upload is part of what is being approved, so it has to be openable —
    // but a bare filename is not a URL, and the signer has no account here to
    // authenticate a download with.
    $this->form->update([
        'properties' => [['id' => 'photo', 'type' => 'files', 'name' => 'Attachment']],
    ]);
    $submission = $this->form->submissions()->create([
        'data' => ['photo' => ['evidence.png']],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $token = SigningFlowService::make()->issueTokenFor($due[0]);

    $files = $this->getJson(route('signing.show', $token))->assertOk()->json('document.fields.0.files');

    expect($files)->toHaveCount(1)
        ->and($files[0]['name'])->toBe('evidence.png')
        ->and($files[0]['url'])->toContain('signature=');
});

it('treats an upload-backed url question as an attachment', function () {
    // It stores a filename exactly like a files question does, so rendering
    // it as a link would point the signer at a storage path.
    $this->form->update([
        'properties' => [['id' => 'doc', 'type' => 'url', 'file_upload' => true, 'name' => 'Contract']],
    ]);
    $submission = $this->form->submissions()->create([
        'data' => ['doc' => 'contract.pdf'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $token = SigningFlowService::make()->issueTokenFor($due[0]);

    $this->getJson(route('signing.show', $token))
        ->assertOk()
        ->assertJsonPath('document.fields.0.type', 'files')
        ->assertJsonPath('document.fields.0.files.0.name', 'contract.pdf');
});

it('does not leak filenames from a chain that started before types were pinned', function () {
    // Chains are long-lived by design, so a round-trip that was already in
    // flight when this shipped must not be the one document that still shows
    // a signature filename and a Stripe id to a third party.
    $this->form->update([
        'properties' => [
            ['id' => 'signature', 'type' => 'signature', 'name' => 'Signature'],
            ['id' => 'pay', 'type' => 'payment', 'name' => 'Payment'],
            ['id' => 'photo', 'type' => 'files', 'name' => 'Attachment'],
        ],
    ]);
    $submission = $this->form->submissions()->create([
        'data' => ['signature' => 'sign_legacy.png', 'pay' => 'pi_LegacyCharge', 'photo' => ['old.png']],
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $participant = $due[0];

    // Exactly what a participant row looked like before the type was pinned.
    $meta = $participant->meta;
    $meta['snapshot_fields'] = array_map(
        fn ($field) => ['id' => $field['id'], 'label' => $field['label']],
        $meta['snapshot_fields']
    );
    $participant->forceFill(['meta' => $meta])->save();

    $token = SigningFlowService::make()->issueTokenFor($participant->fresh());

    $document = $this->getJson(route('signing.show', $token))->assertOk()->json('document');

    expect(json_encode($document))->not->toContain('sign_legacy.png')
        ->and(json_encode($document))->not->toContain('pi_LegacyCharge')
        ->and($document['fields'][0]['signed'])->toBeTrue()
        ->and($document['fields'][2]['files'][0]['name'])->toBe('old.png');
});

it('still shows a deleted question under the label it was pinned with', function () {
    // The label and value are the immutable document; only the render type is
    // resolved live, so a question removed from the form afterwards must not
    // vanish from a document somebody already signed.
    $this->form->update([
        'properties' => [['id' => 'kept', 'type' => 'text', 'name' => 'Kept']],
    ]);
    $submission = $this->form->submissions()->create([
        'data' => ['kept' => 'here', 'gone' => 'still here'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $token = SigningFlowService::make()->issueTokenFor($due[0]);

    $fields = $this->getJson(route('signing.show', $token))->assertOk()->json('document.fields');

    expect(collect($fields)->pluck('value')->all())->toContain('still here');
});

it('does not hand a stripe payment id to a third-party signer', function () {
    $this->form->update([
        'properties' => [['id' => 'pay', 'type' => 'payment', 'name' => 'Payment']],
    ]);
    $submission = $this->form->submissions()->create([
        'data' => ['pay' => 'pi_3RealChargeId'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $token = SigningFlowService::make()->issueTokenFor($due[0]);

    $response = $this->getJson(route('signing.show', $token))->assertOk();

    expect($response->json('document.fields.0.paid'))->toBeTrue()
        ->and(json_encode($response->json('document')))->not->toContain('pi_3RealChargeId');
});

it('refuses to show or sign a record whose answers no longer match the authenticated snapshot', function () {
    $this->submission->update(['data' => ['q' => 'something else entirely']]);

    $this->getJson(route('signing.show', $this->managerToken))
        ->assertConflict()->assertJsonMissingPath('document');
    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => 'approved',
        'signature' => 'typed:Dana',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertConflict();
    expect($this->manager->fresh()->snapshot)->toBe(['q' => 'the answer'])
        ->and($this->manager->fresh()->signature)->toBeNull();
});

it('gives a stranger nothing', function () {
    $this->getJson(route('signing.show', 'obviously.fake'))
        ->assertNotFound()
        ->assertJsonPath('state', 'invalid')
        ->assertJsonMissingPath('document');
});

it('records that the signer opened the link', function () {
    expect($this->manager->fresh()->first_viewed_at)->toBeNull();

    $this->getJson(route('signing.show', $this->managerToken))->assertOk();

    expect($this->manager->fresh()->first_viewed_at)->not->toBeNull();
});

it('keeps the moment the signer first opened it', function () {
    // The first view is the evidence of receipt. A later visit must not
    // overwrite it, or the owner loses the only proof a silent manager ever
    // got the email.
    $this->getJson(route('signing.show', $this->managerToken))->assertOk();
    $first = $this->manager->fresh()->first_viewed_at;

    $this->travel(1)->hour();
    $this->getJson(route('signing.show', $this->managerToken))->assertOk();

    expect($this->manager->fresh()->first_viewed_at->timestamp)->toBe($first->timestamp);
});

it('tells a signer whose turn has not come, without showing them nothing', function () {
    $this->getJson(route('signing.show', directorToken()))
        ->assertOk()
        ->assertJsonPath('state', 'not_yet_their_turn');
});

/*
| Signing
*/

it('advances the chain when the first manager signs', function () {
    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => 'approved',
        'signature' => 'data:image/png;base64,iVBORw0KGgo=',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk()->assertJsonPath('flow_completed', false);

    expect($this->submission->fresh()->current_routing_order)->toBe(2)
        ->and($this->manager->fresh()->status)
        ->toBe(FormSubmissionParticipant::STATUS_COMPLETED);
});

it('completes the round-trip when the last manager signs', function () {
    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => 'approved',
        'signature' => 'data:image/png;base64,iVBORw0KGgo=',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();

    $this->postJson(route('signing.submit', directorToken()), [
        'decision' => 'approved',
        'signature' => 'data:image/png;base64,iVBORw0KGgo=',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk()->assertJsonPath('flow_completed', true);

    expect($this->submission->fresh()->routing_status)
        ->toBe(FormSubmission::ROUTING_COMPLETED);
});

it('refuses to record a signature step with no signature', function () {
    // Accepting an empty one produces a legally worthless row that still reads
    // as "signed" on the dashboard and on the certificate.
    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => 'approved',
    ])->assertStatus(422);

    expect($this->manager->fresh()->status)
        ->not->toBe(FormSubmissionParticipant::STATUS_COMPLETED);
});

it('spends the link the moment it is used', function () {
    // Anyone who later reads the mailbox, or the forwarded thread, must not be
    // able to act as the signer a second time. What makes that true is the
    // recorded decision, not the stored hash: the hash stays as proof of which
    // token the caller holds, so the person who signed can still be shown what
    // they signed, while a second attempt is refused.
    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => 'approved',
        'signature' => 'data:image/png;base64,iVBORw0KGgo=',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();

    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => 'declined',
        'comment' => 'changed my mind',
    ])->assertStatus(409);

    expect($this->manager->fresh()->decision)->toBe('approved');
});

it('shows a signer who already signed their receipt, not an invalid link', function () {
    // Their link is spent, but the signature on it proved it was genuinely
    // ours. Telling a manager who signed an hour ago that their link is
    // "invalid" is how this category of product earns support tickets.
    $payload = [
        'decision' => 'approved',
        'signature' => 'data:image/png;base64,iVBORw0KGgo=',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ];

    $this->postJson(route('signing.submit', $this->managerToken), $payload)->assertOk();

    $this->getJson(route('signing.show', $this->managerToken))
        ->assertOk()
        ->assertJsonPath('state', 'already_completed')
        ->assertJsonPath('document.answers.q', 'the answer');
});

it('does not let the same signer sign twice', function () {
    $payload = [
        'decision' => 'approved',
        'signature' => 'data:image/png;base64,iVBORw0KGgo=',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ];

    $this->postJson(route('signing.submit', $this->managerToken), $payload)->assertOk();
    $this->postJson(route('signing.submit', $this->managerToken), $payload)
        ->assertStatus(409)
        ->assertJsonPath('state', 'already_completed');

    expect($this->submission->fresh()->current_routing_order)->toBe(2);
});

it('does not let a later signer jump the queue', function () {
    $this->postJson(route('signing.submit', directorToken()), [
        'decision' => 'approved',
        'signature' => 'data:image/png;base64,iVBORw0KGgo=',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertStatus(409)->assertJsonPath('state', 'not_yet_their_turn');

    expect($this->submission->fresh()->current_routing_order)->toBe(1);
});

/*
| Declining
*/

it('kills the whole round-trip when a signer declines', function () {
    // Continuing to the next manager after a refusal collects signatures for a
    // document that is already dead — real people's names on something that
    // will never take effect.
    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => 'declined',
        'comment' => 'Wrong amount.',
    ])->assertOk()->assertJsonPath('state', 'declined');

    $submission = $this->submission->fresh();

    expect($submission->routing_status)->toBe(FormSubmission::ROUTING_DECLINED);

    $director = $submission->participants()->where('routing_order', 2)->first();

    expect($director->access_token_hash)->toBeNull();
});

it('keeps the reason a signer gave', function () {
    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => 'declined',
        'comment' => 'Budget not approved yet.',
    ])->assertOk();

    expect($this->manager->fresh()->decision_comment)->toBe('Budget not approved yet.');
});

it('rejects a decision it does not recognise', function () {
    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => 'whatever',
    ])->assertStatus(422);
});

it('emails the next manager as soon as the first one signs', function () {
    Mail::fake();

    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,AAAA',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();

    // Without this the chain dies quietly at step one: the first manager is
    // thanked, the document advances, and the second manager is never told
    // anything. From the owner's dashboard that is indistinguishable from a
    // manager who has simply not got round to it yet.
    Mail::assertQueued(\App\Mail\Forms\SigningInvitationMail::class, function ($mail) {
        return $mail->hasTo('director@example.com');
    });

    $director = $this->submission->participants()
        ->where('email', 'director@example.com')
        ->first();

    expect($director->status)->toBe(FormSubmissionParticipant::STATUS_NOTIFIED)
        ->and($director->invited_at)->not->toBeNull();
});

it('emails nobody else once the last manager signs', function () {
    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,AAAA',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();

    Mail::fake();

    $this->postJson(route('signing.submit', directorToken(), ), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,AAAA',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();

    Mail::assertNotQueued(\App\Mail\Forms\SigningInvitationMail::class);
});

it('stops inviting anyone when a manager declines', function () {
    Mail::fake();

    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => FormSubmissionParticipant::DECISION_DECLINED,
    ])->assertOk();

    // Collecting the director's signature on a document the manager has
    // already refused would put a real person's name on something dead.
    Mail::assertNotQueued(\App\Mail\Forms\SigningInvitationMail::class);
});

it('starts the next signer expiry clock when they are invited, not when the form was filled', function () {
    Mail::fake();

    $director = $this->submission->participants()
        ->where('email', 'director@example.com')
        ->first();

    // Nothing is issued to them yet: they have not been asked.
    expect($director->access_token_hash)->toBeNull()
        ->and($director->token_expires_at)->toBeNull();

    $this->travel(10)->days();

    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,AAAA',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();

    $director->refresh();

    // Reusing the link minted at submission time would have left the director
    // a token that had been expiring for ten days while the manager sat on it,
    // so a slow first approver silently sabotages everyone behind them. The
    // link is re-issued, and the clock starts when they are actually asked.
    expect($director->access_token_hash)->not->toBeNull()
        ->and($director->token_expires_at->isAfter(now()->addDays(13)))->toBeTrue();
});

it('tells everyone who took part when the document completes', function () {
    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,AAAA',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();

    Mail::fake();

    $this->postJson(route('signing.submit', directorToken()), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,AAAA',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();

    // "Did that ever get approved?" is the question this feature exists to
    // stop people having to ask. Someone who signed a fortnight ago has no
    // other way to find out how it ended.
    Mail::assertQueued(
        \App\Mail\Forms\SigningOutcomeMail::class,
        fn ($mail) => $mail->hasTo('manager@example.com') && $mail->outcome === 'completed'
    );
    Mail::assertQueued(
        \App\Mail\Forms\SigningOutcomeMail::class,
        fn ($mail) => $mail->hasTo('director@example.com')
    );
});

it('tells the earlier signers when somebody later declines', function () {
    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'data:image/png;base64,AAAA',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertOk();

    Mail::fake();

    $this->postJson(route('signing.submit', directorToken()), [
        'decision' => FormSubmissionParticipant::DECISION_DECLINED,
        'comment' => 'Wrong counterparty',
    ])->assertOk();

    // The manager put their name to something that is now dead. Without this
    // they go on believing the document is live.
    Mail::assertQueued(
        \App\Mail\Forms\SigningOutcomeMail::class,
        fn ($mail) => $mail->hasTo('manager@example.com')
            && $mail->outcome === 'declined'
            && $mail->reason === 'Wrong counterparty'
    );
});

it('does not tell somebody about a document they were never shown', function () {
    Mail::fake();

    // The director was never invited — the manager declined first. Telling
    // them "the thing you never saw is dead" is noise.
    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => FormSubmissionParticipant::DECISION_DECLINED,
        'comment' => 'No',
    ])->assertOk();

    Mail::assertNotQueued(
        \App\Mail\Forms\SigningOutcomeMail::class,
        fn ($mail) => $mail->hasTo('director@example.com')
    );
});

it('flattens a repeatable group into labelled lines on the document', function () {
    // A group answer is a list of objects keyed by child field id. Handed to
    // the page as a value it renders as `[object Object]`; joined generically
    // it is a run of bare numbers with nothing saying which amount belongs to
    // which budget line — on a document a manager is about to approve.
    $this->form->update([
        'properties' => [[
            'id' => 'alloc',
            'type' => 'repeater',
            'name' => 'Budget allocations',
            'repeater' => ['fields' => [
                ['id' => 'sect', 'type' => 'text', 'name' => 'Budget line'],
                ['id' => 'amt', 'type' => 'number', 'name' => 'Amount'],
            ]],
        ]],
    ]);
    $submission = $this->form->submissions()->create([
        'data' => ['alloc' => [
            ['sect' => 'A', 'amt' => 100],
            ['sect' => 'B', 'amt' => 200],
        ]],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $token = SigningFlowService::make()->issueTokenFor($due[0]);

    $value = $this->getJson(route('signing.show', $token))->assertOk()->json('document.fields.0.value');

    expect($value)->toBe("Budget line: A, Amount: 100\nBudget line: B, Amount: 200");
});

it('shows a signer the group labels pinned to the response, not renamed ones', function () {
    // Chains outlive edits: a manager approving a March allocation must read
    // March's wording, not what a column was renamed to in July.
    $this->form->update([
        'properties' => [[
            'id' => 'alloc',
            'type' => 'repeater',
            'name' => 'Budget allocations',
            'repeater' => ['fields' => [['id' => 'sect', 'type' => 'text', 'name' => 'Renamed in July']]],
        ]],
    ]);
    $submission = $this->form->submissions()->create([
        'data' => ['alloc' => [['sect' => 'A']]],
        'status' => FormSubmission::STATUS_COMPLETED,
        'meta' => ['repeaters' => ['version' => 1, 'groups' => ['alloc' => [
            'name' => 'Budget allocations',
            'fields' => [['id' => 'sect', 'type' => 'text', 'name' => 'Budget line in March']],
        ]]]],
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $token = SigningFlowService::make()->issueTokenFor($due[0]);

    $record = $submission->fresh()->meta['signing_form_snapshots']['0'];
    expect($record['form']['properties'][0]['repeater']['fields'][0]['name'])->toBe('Budget line in March')
        ->and(\App\Services\Signature\SignatureEvidenceIntegrity::verifyFormSnapshot($submission, $record))->toBeTrue();

    $meta = $submission->fresh()->meta;
    $meta['repeaters']['groups']['alloc']['fields'][0]['name'] = 'Mutated after initiation';
    $submission->update(['meta' => $meta]);
    $value = $this->getJson(route('signing.show', $token))->assertOk()->json('document.fields.0.value');
    expect($value)->toBe('Budget line in March: A');
});
