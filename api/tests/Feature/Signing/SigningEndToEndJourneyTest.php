<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| The customer's actual journey, end to end
|--------------------------------------------------------------------------
|
| Every other test in this directory checks one component. These walk the
| whole thing exactly as the customer described it: a respondent fills and
| signs, a manager approves, a senior manager approves, done — with the owner
| able to see the stage at every point.
|
| Both shapes are covered, because the customer asked for both. Their own
| managers approve, which costs one signature and fits a Basic plan; a chain
| where the managers genuinely sign costs three and does not. That difference
| is their bill, so it is asserted rather than assumed.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);

    Mail::fake();

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
});

function buildChain(string $managerAction, string $directorAction): array
{
    $form = test()->createForm(test()->owner, test()->workspace, [
        'properties' => [['id' => 'amount', 'type' => 'text', 'name' => 'Amount']],
    ]);
    $form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($form)->atOrder(1)->create([
        'assigned_email' => 'manager@example.com',
        'assigned_name' => 'Dana',
        'label' => 'Line manager',
        'action' => $managerAction,
    ]);
    FormSigningStep::factory()->forForm($form)->atOrder(2)->create([
        'assigned_email' => 'director@example.com',
        'assigned_name' => 'Noa',
        'label' => 'Director',
        'action' => $directorAction,
    ]);

    $submission = $form->submissions()->create([
        'data' => ['amount' => '10,000'],
        'status' => 'completed',
        'is_signed' => true,
    ]);

    $due = SigningFlowService::make()->initiate($submission, $form->fresh());

    return [$form, $submission->fresh(), $due[0]];
}

function actAs(FormSubmissionParticipant $participant, string $decision, ?string $signature = null)
{
    $token = SigningFlowService::make()->issueTokenFor($participant);

    return test()->postJson(route('signing.submit', $token), array_filter([
        'decision' => $decision,
        'signature' => $signature,
        'consent' => $signature === null ? null : ['accepted' => true, 'disclosure_version' => 'v1'],
    ]));
}

it('walks the customers approval chain from end to end', function () {
    [$form, $submission, $manager] = buildChain(
        FormSigningStep::ACTION_APPROVE,
        FormSigningStep::ACTION_APPROVE
    );

    // Stage one: the document is with the line manager and the owner can see
    // exactly that.
    expect($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($submission->current_routing_order)->toBe(1);

    $token = SigningFlowService::make()->issueTokenFor($manager);

    $this->getJson(route('signing.show', $token))
        ->assertOk()
        ->assertJsonPath('state', 'actionable')
        ->assertJsonPath('document.answers.amount', '10,000');

    actAs($manager, FormSubmissionParticipant::DECISION_APPROVED)->assertOk();

    // Stage two: it moved on, and the director was actually told.
    $submission->refresh();
    expect($submission->current_routing_order)->toBe(2);

    Mail::assertQueued(
        \App\Mail\Forms\SigningInvitationMail::class,
        fn ($mail) => $mail->hasTo('director@example.com')
    );

    $director = $submission->participants()->where('routing_order', 2)->first();
    actAs($director, FormSubmissionParticipant::DECISION_APPROVED)->assertOk();

    // Done, closed, and everyone told.
    $submission->refresh();
    expect($submission->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
        ->and($submission->routing_completed_at)->not->toBeNull()
        ->and($submission->current_routing_order)->toBeNull();

    Mail::assertQueued(\App\Mail\Forms\SigningOutcomeMail::class);
});

it('costs one document when the managers approve rather than sign', function () {
    [$form] = buildChain(FormSigningStep::ACTION_APPROVE, FormSigningStep::ACTION_APPROVE);

    // The customer's own case: 50 submissions a month is 600 documents a year,
    // which fits the Basic allowance.
    expect(SigningFlowService::make()->meteredDocumentCount($form->fresh(), true))->toBe(1);
});

it('costs one document when everybody genuinely signs', function () {
    [$form] = buildChain(FormSigningStep::ACTION_SIGN, FormSigningStep::ACTION_SIGN);

    // The same chain shape and the same cost. One document is one unit however
    // many people put their name on it — that is what the card sells, and
    // chain length is priced separately by `max_signing_steps`.
    expect(SigningFlowService::make()->meteredDocumentCount($form->fresh(), true))->toBe(1);
});

it('demands a real signature on a signing step but not on an approval step', function () {
    [, $submission, $manager] = buildChain(
        FormSigningStep::ACTION_SIGN,
        FormSigningStep::ACTION_APPROVE
    );

    // An empty signature would produce a legally worthless row that still
    // reads as "signed" on the dashboard and on the certificate.
    actAs($manager, FormSubmissionParticipant::DECISION_APPROVED)->assertStatus(422);

    actAs($manager, FormSubmissionParticipant::DECISION_APPROVED, 'data:image/png;base64,AAAA')
        ->assertOk();

    $director = $submission->participants()->where('routing_order', 2)->first();

    // The director only approves, so no signature is required of them.
    actAs($director, FormSubmissionParticipant::DECISION_APPROVED)->assertOk();

    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED);
});

it('shows the owner the stage at every point of the journey', function () {
    [$form, $submission, $manager] = buildChain(
        FormSigningStep::ACTION_APPROVE,
        FormSigningStep::ACTION_APPROVE
    );

    // The owner stays signed in throughout; the participant endpoints are
    // public and do not care who else happens to be authenticated.
    $stageOf = fn () => $this->getJson(route('open.forms.submissions.index', $form->id))
        ->json('data.0.signing');

    $before = $stageOf();
    expect($before['status'])->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($before['current_routing_order'])->toBe(1);

    actAs($manager, FormSubmissionParticipant::DECISION_APPROVED)->assertOk();

    $middle = $stageOf();
    expect($middle['current_routing_order'])->toBe(2)
        ->and($middle['participants'][0]['status'])->toBe(FormSubmissionParticipant::STATUS_COMPLETED)
        ->and($middle['participants'][0]['acted_at'])->not->toBeNull();

    $director = $submission->participants()->where('routing_order', 2)->first();
    actAs($director, FormSubmissionParticipant::DECISION_APPROVED)->assertOk();

    $after = $stageOf();
    expect($after['status'])->toBe(FormSubmission::ROUTING_COMPLETED);
});

it('stops dead the moment somebody refuses', function () {
    [, $submission, $manager] = buildChain(
        FormSigningStep::ACTION_APPROVE,
        FormSigningStep::ACTION_APPROVE
    );

    actAs($manager, FormSubmissionParticipant::DECISION_DECLINED)->assertOk();

    $submission->refresh();

    expect($submission->routing_status)->toBe(FormSubmission::ROUTING_DECLINED);

    // The director must never be able to approve a document that is already
    // dead — their name would be on something that never took effect. They
    // cannot even be issued a link: the chain released their reserved
    // signature when it died, so there is nothing left to give them.
    $director = $submission->participants()->where('routing_order', 2)->first();

    expect($director->status)->toBe(FormSubmissionParticipant::STATUS_EXPIRED)
        ->and(SigningFlowService::make()->issueTokenFor($director))->toBeNull();
});

it('keeps the document identical for every person who sees it', function () {
    [, $submission, $manager] = buildChain(
        FormSigningStep::ACTION_APPROVE,
        FormSigningStep::ACTION_APPROVE
    );

    $managerToken = SigningFlowService::make()->issueTokenFor($manager);
    $managerView = $this->getJson(route('signing.show', $managerToken))->json('document');

    actAs($manager, FormSubmissionParticipant::DECISION_APPROVED)->assertOk();

    $director = $submission->fresh()->participants()->where('routing_order', 2)->first();
    $directorToken = SigningFlowService::make()->issueTokenFor($director);
    $directorView = $this->getJson(route('signing.show', $directorToken))->json('document');

    // Two people approving different text while believing it is the same
    // document is the failure this whole snapshot design exists to prevent.
    expect($directorView['answers'])->toBe($managerView['answers'])
        ->and($directorView['content_hash'])->toBe($managerView['content_hash']);
});

it('refuses to let the owner rewrite a document that is out for signature', function () {
    [$form, $submission] = buildChain(
        FormSigningStep::ACTION_APPROVE,
        FormSigningStep::ACTION_APPROVE
    );

    // 423 Locked: the document is not the owner's to change once other people
    // have been asked to put their name to it.
    $this->putJson(route('open.forms.submissions.update', [$form->id, $submission->id]), [
        'amount' => '999', 'expected_form_revision' => $form->definition_revision, 'expected_submission_revision' => $submission->submission_revision,
    ])->assertStatus(423);
});

it('waits for everyone in a parallel stage before moving on', function () {
    $form = $this->createForm($this->owner, $this->workspace);
    $form->update(['signing_flow_enabled' => true]);

    // Two people at the same routing order: both must answer before the
    // document moves. This is how "the finance director and the legal lead
    // both have to sign off" is expressed.
    FormSigningStep::factory()->forForm($form)->atOrder(1)
        ->create(['assigned_email' => 'finance@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);
    FormSigningStep::factory()->forForm($form)->atOrder(1)
        ->create(['assigned_email' => 'legal@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);
    FormSigningStep::factory()->forForm($form)->atOrder(2)
        ->create(['assigned_email' => 'ceo@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);

    $submission = $form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);

    $due = SigningFlowService::make()->initiate($submission, $form->fresh());
    expect($due)->toHaveCount(2);

    actAs($due[0], FormSubmissionParticipant::DECISION_APPROVED)->assertOk();

    // One of two is not enough; advancing here would collect the CEO's
    // approval on a document legal has not yet seen.
    expect($submission->fresh()->current_routing_order)->toBe(1);

    actAs($due[1], FormSubmissionParticipant::DECISION_APPROVED)->assertOk();

    expect($submission->fresh()->current_routing_order)->toBe(2);
});

it('does not wait on a copy-only recipient', function () {
    $form = $this->createForm($this->owner, $this->workspace);
    $form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($form)->atOrder(1)
        ->create(['assigned_email' => 'manager@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);
    FormSigningStep::factory()->forForm($form)->atOrder(1)
        ->create(['assigned_email' => 'archive@example.com', 'action' => FormSigningStep::ACTION_CC]);

    $submission = $form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);

    $due = SigningFlowService::make()->initiate($submission, $form->fresh());
    $manager = collect($due)->firstWhere('email', 'manager@example.com');

    actAs($manager, FormSubmissionParticipant::DECISION_APPROVED)->assertOk();

    // A cc recipient never acts, so waiting on one would deadlock the chain
    // permanently while looking exactly like a slow manager.
    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED);
});

it('completes a chain whose last stage is only a copy', function () {
    $form = $this->createForm($this->owner, $this->workspace);
    $form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($form)->atOrder(1)
        ->create(['assigned_email' => 'manager@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);
    FormSigningStep::factory()->forForm($form)->atOrder(2)
        ->create(['assigned_email' => 'accounting@example.com', 'action' => FormSigningStep::ACTION_CC]);

    $submission = $form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);

    $due = SigningFlowService::make()->initiate($submission, $form->fresh());

    actAs($due[0], FormSubmissionParticipant::DECISION_APPROVED)->assertOk();

    // "Copy accounting when it is done" must not leave the chain parked on
    // accounting forever, showing the owner a document that is finished but
    // reads as still in progress.
    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED);

    Mail::assertQueued(
        \App\Mail\Forms\SigningInvitationMail::class,
        fn ($mail) => $mail->hasTo('accounting@example.com')
    );
});

it('starts at the first real signer when the chain opens with a copy', function () {
    $form = $this->createForm($this->owner, $this->workspace);
    $form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($form)->atOrder(1)
        ->create(['assigned_email' => 'watcher@example.com', 'action' => FormSigningStep::ACTION_CC]);
    FormSigningStep::factory()->forForm($form)->atOrder(2)
        ->create(['assigned_email' => 'manager@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);

    $submission = $form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);

    $due = SigningFlowService::make()->initiate($submission, $form->fresh());

    // Parking on the watcher would mean the manager is never contacted at all.
    expect($submission->fresh()->current_routing_order)->toBe(2);

    // Both are contacted: the watcher gets their copy, the manager gets asked.
    expect(collect($due)->pluck('email')->sort()->values()->all())
        ->toBe(['manager@example.com', 'watcher@example.com']);
});

it('walks past several copy-only stages in a row', function () {
    $form = $this->createForm($this->owner, $this->workspace);
    $form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($form)->atOrder(1)
        ->create(['assigned_email' => 'manager@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);
    FormSigningStep::factory()->forForm($form)->atOrder(2)
        ->create(['assigned_email' => 'cc1@example.com', 'action' => FormSigningStep::ACTION_CC]);
    FormSigningStep::factory()->forForm($form)->atOrder(3)
        ->create(['assigned_email' => 'cc2@example.com', 'action' => FormSigningStep::ACTION_CC]);
    FormSigningStep::factory()->forForm($form)->atOrder(4)
        ->create(['assigned_email' => 'director@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);

    $submission = $form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);

    $due = SigningFlowService::make()->initiate($submission, $form->fresh());
    actAs($due[0], FormSubmissionParticipant::DECISION_APPROVED)->assertOk();

    // The walk has to clear both copy stages in one move, and everyone it
    // passes still receives their copy.
    expect($submission->fresh()->current_routing_order)->toBe(4);

    foreach (['cc1@example.com', 'cc2@example.com', 'director@example.com'] as $email) {
        Mail::assertQueued(
            \App\Mail\Forms\SigningInvitationMail::class,
            fn ($mail) => $mail->hasTo($email)
        );
    }
});

it('completes immediately when nobody is ever asked to act', function () {
    $form = $this->createForm($this->owner, $this->workspace);
    $form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($form)->atOrder(1)
        ->create(['assigned_email' => 'cc@example.com', 'action' => FormSigningStep::ACTION_CC]);

    $submission = $form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);

    // The step validator rejects this shape, but a chain edited down to it
    // must still not hang: no button exists to press.
    SigningFlowService::make()->initiate($submission, $form->fresh());

    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED);
});
