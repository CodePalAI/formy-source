<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\Signing\SigningFlowService;

/*
|--------------------------------------------------------------------------
| Signing flow lifecycle
|--------------------------------------------------------------------------
|
| Initiation decides whether a document goes out for approval at all, and
| advancement decides when it has been approved. Both are places where being
| quietly wrong is worse than failing: a flow that does not start leaves an
| owner believing a contract is with their manager, and a flow that advances
| early treats an unsigned document as executed.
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

    $this->service = SigningFlowService::make();
});

function makeStep(array $overrides = []): FormSigningStep
{
    return FormSigningStep::factory()
        ->forForm(test()->form)
        ->create($overrides);
}

function makeSubmission(array $data = ['q' => 'answer']): FormSubmission
{
    return test()->form->submissions()->create([
        'data' => $data,
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
}

/*
| Initiation
*/

it('does not start a flow for a draft', function () {
    // A save-and-resume draft is not a document. Starting a legal round-trip
    // from one emails managers a half-filled form, then silently replaces it
    // when the respondent comes back to finish.
    makeStep();

    expect($this->service->shouldInitiate($this->form->fresh(), isPartial: true))->toBeFalse()
        ->and($this->service->shouldInitiate($this->form->fresh(), isPartial: false))->toBeTrue();
});

it('does not start a flow when the form has it switched off', function () {
    makeStep();
    $this->form->update(['signing_flow_enabled' => false]);

    expect($this->service->shouldInitiate($this->form->fresh(), false))->toBeFalse();
});

it('does not start a flow when the form has no steps', function () {
    expect($this->service->shouldInitiate($this->form->fresh(), false))->toBeFalse();
});

it('starts a flow on any plan, including free', function () {
    // The feature shipped gated — first to Unlimited, then behind a per-account
    // flag. Both gates are gone, and a plan matrix that quietly said otherwise
    // would leave the builder visible and every document unrouted.
    foreach (['free', 'basic', 'pro'] as $tier) {
        $user = $tier === 'free' ? $this->createUser() : $this->createUserOnTier($tier);
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);
        $form->update(['signing_flow_enabled' => true]);
        FormSigningStep::factory()->forForm($form)->create();

        expect($this->service->shouldInitiate($form->fresh(), false))->toBeTrue();
    }
});

it('creates one participant per step and returns only the first group', function () {
    makeStep(['routing_order' => 1, 'assigned_email' => 'first@example.com']);
    makeStep(['routing_order' => 2, 'assigned_email' => 'second@example.com']);

    $submission = makeSubmission();
    $due = $this->service->initiate($submission, $this->form->fresh());

    expect($submission->participants()->count())->toBe(2)
        ->and($due)->toHaveCount(1)
        ->and($due[0]->email)->toBe('first@example.com');

    $submission->refresh();
    expect($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($submission->current_routing_order)->toBe(1)
        ->and($submission->routing_started_at)->not->toBeNull();
});

it('routes a completed response even when the respondent did not sign', function () {
    makeStep();
    $this->form->update([
        'properties' => [['id' => 'q', 'type' => 'text', 'name' => 'Question']],
    ]);
    $submission = makeSubmission(['q' => 'answer']);

    $due = $this->service->initiate($submission, $this->form->fresh());

    expect($due)->toHaveCount(1)
        ->and($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($submission->fresh()->is_signed)->toBeFalse();
});

it('pins an authenticated display snapshot on successful initiation for signed and routed-only responses', function (bool $signed) {
    makeStep();
    $this->form->update([
        'title' => 'Original agreement',
        'properties' => [['id' => 'q', 'type' => 'text', 'name' => 'Original question']],
    ]);
    $submission = makeSubmission();
    $submission->update(['is_signed' => $signed]);
    $this->service->initiate($submission, $this->form->fresh());

    $record = $submission->fresh()->meta['signing_form_snapshots']['0'];
    expect($record['form']['title'])->toBe('Original agreement')
        ->and($record['form']['properties'][0]['name'])->toBe('Original question')
        ->and($record['answers_sha256'])->toBe(FormSubmission::computeDocumentHash($submission->data))
        ->and(\App\Services\Signature\SignatureEvidenceIntegrity::verifyFormSnapshot($submission, $record))->toBeTrue();

    $this->form->update(['title' => 'Changed after sending']);
    $this->service->initiate($submission->fresh(), $this->form->fresh());
    expect($submission->fresh()->meta['signing_form_snapshots']['0'])->toBe($record);
})->with([true, false]);

it('preserves an already captured revision and does not snapshot an unsuccessful initiation', function () {
    $submission = makeSubmission();
    expect($this->service->initiate($submission, $this->form->fresh()))->toBe([])
        ->and($submission->fresh()->meta['signing_form_snapshots'] ?? null)->toBeNull();

    makeStep();
    $record = \App\Services\Signature\SignatureEvidenceIntegrity::sealFormSnapshot($submission, $this->form);
    $submission->update(['meta' => ['signing_form_snapshots' => ['0' => $record], 'other' => 'preserved']]);
    $this->form->update(['title' => 'Later editor title']);
    $this->service->initiate($submission, $this->form->fresh());

    expect($submission->fresh()->meta['signing_form_snapshots']['0'])->toBe($record)
        ->and($submission->fresh()->meta['other'])->toBe('preserved');
});

it('keeps the first signer authenticated wording when initiating the same initial revision', function () {
    makeStep();
    $this->form->update(['title' => 'First signer wording']);
    $submission = makeSubmission();
    $evidence = \App\Services\Signature\SignatureEvidenceIntegrity::seal($submission, [
        'version' => 2,
        'form_snapshot' => \App\Services\Signature\SignatureEvidenceIntegrity::snapshot($this->form),
    ]);
    $submission->update(['is_signed' => true, 'meta' => ['signature_evidence' => $evidence]]);
    $this->form->update(['title' => 'Subsequent editor wording']);

    $this->service->initiate($submission, $this->form->fresh());

    expect($submission->fresh()->meta['signing_form_snapshots']['0']['form']['title'])
        ->toBe('First signer wording');
});

it('captures revised wording under a new revision without replacing the earlier snapshot', function () {
    makeStep();
    $submission = makeSubmission();
    $first = \App\Services\Signature\SignatureEvidenceIntegrity::sealFormSnapshot($submission, $this->form);
    $submission->update(['revision' => 1, 'meta' => ['signing_form_snapshots' => ['0' => $first]]]);
    $this->form->update(['title' => 'Revised agreement']);

    $this->service->initiate($submission, $this->form->fresh());

    $records = $submission->fresh()->meta['signing_form_snapshots'];
    expect($records['0'])->toBe($first)
        ->and($records['1']['form']['title'])->toBe('Revised agreement')
        ->and(\App\Services\Signature\SignatureEvidenceIntegrity::verifyFormSnapshot($submission, $records['1']))->toBeTrue();
});

it('returns every participant of a parallel first group', function () {
    makeStep(['routing_order' => 1, 'assigned_email' => 'a@example.com']);
    makeStep(['routing_order' => 1, 'assigned_email' => 'b@example.com']);

    $due = $this->service->initiate(makeSubmission(), $this->form->fresh());

    expect($due)->toHaveCount(2);
});

it('binds every participant to what the document said at the time', function () {
    makeStep();
    $submission = makeSubmission(['salary' => '12000']);

    $this->service->initiate($submission, $this->form->fresh());
    $participant = $submission->participants()->sole();

    expect($participant->snapshot)->toBe(['salary' => '12000'])
        ->and($participant->content_hash)
        ->toBe(FormSubmission::computeDocumentHash(['salary' => '12000']));
});

it('pins the form structure so a later edit cannot rewrite the document', function () {
    makeStep();
    $submission = makeSubmission();
    $form = $this->form->fresh();

    $this->service->initiate($submission, $form);
    $pinned = $submission->fresh()->form_structure_hash;

    expect($pinned)->not->toBeNull();

    $form->update(['properties' => [['id' => 'new', 'type' => 'text']]]);

    expect(SigningFlowService::formStructureHash($form->fresh()))->not->toBe($pinned);
});

it('stores only a hash of each signing link', function () {
    makeStep();
    $submission = makeSubmission();

    $due = $this->service->initiate($submission, $this->form->fresh());
    $raw = SigningFlowService::make()->issueTokenFor($due[0]);

    expect($raw)->toBeString();

    $stored = $submission->participants()->sole()->access_token_hash;
    expect($stored)->toBe(hash('sha256', $raw))
        ->and($stored)->not->toBe($raw);
});

it('keeps the token hash out of anything serialized', function () {
    // A participant is rendered into an owner-facing API response. Leaking
    // the hash there would let anyone who can read one replay it against the
    // lookup and open a document that is not theirs.
    makeStep();
    $submission = makeSubmission();
    $this->service->initiate($submission, $this->form->fresh());

    expect($submission->participants()->sole()->toArray())
        ->not->toHaveKey('access_token_hash');
});

it('resolves a recipient from an answer on the submission', function () {
    makeStep(['routing_order' => 1, 'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
        'assigned_field_id' => 'manager_email', 'assigned_email' => null]);

    $submission = makeSubmission(['manager_email' => 'Dana@Example.COM']);
    $this->service->initiate($submission, $this->form->fresh());

    // Normalised, so the address that receives the link and the address the
    // audit trail records are the same string.
    expect($submission->participants()->sole()->email)->toBe('dana@example.com');
});

it('refuses the whole flow rather than dropping an undeliverable step', function () {
    // The documented failure of every competitor in this space: the owner
    // believes a document went for approval and it simply did not, because
    // one recipient could not be resolved and was skipped in silence.
    makeStep(['routing_order' => 1, 'assigned_email' => 'ok@example.com']);
    makeStep(['routing_order' => 2, 'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
        'assigned_field_id' => 'missing_field', 'assigned_email' => null]);

    $submission = makeSubmission(['something_else' => 'x']);
    $due = $this->service->initiate($submission, $this->form->fresh());

    expect($due)->toBe([])
        ->and($submission->participants()->count())->toBe(0)
        ->and($submission->fresh()->routing_status)->toBeNull();
});

it('refuses a malformed recipient the same way', function () {
    makeStep(['routing_order' => 1, 'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
        'assigned_field_id' => 'manager_email', 'assigned_email' => null]);

    $submission = makeSubmission(['manager_email' => 'not-an-email']);

    expect($this->service->initiate($submission, $this->form->fresh()))->toBe([])
        ->and($submission->fresh()->routing_status)->toBeNull();
});

/*
| Advancement
*/

it('does not advance while anyone in the group is outstanding', function () {
    makeStep(['routing_order' => 1, 'assigned_email' => 'a@example.com']);
    makeStep(['routing_order' => 1, 'assigned_email' => 'b@example.com']);
    makeStep(['routing_order' => 2, 'assigned_email' => 'c@example.com']);

    $submission = makeSubmission();
    $this->service->initiate($submission, $this->form->fresh());

    $submission->participants()->where('email', 'a@example.com')
        ->update(['status' => FormSubmissionParticipant::STATUS_COMPLETED]);

    expect($this->service->advance($submission->id)['advanced'])->toBeFalse()
        ->and($submission->fresh()->current_routing_order)->toBe(1);
});

it('advances once the whole group is through', function () {
    makeStep(['routing_order' => 1, 'assigned_email' => 'a@example.com']);
    makeStep(['routing_order' => 2, 'assigned_email' => 'b@example.com']);

    $submission = makeSubmission();
    $this->service->initiate($submission, $this->form->fresh());
    $submission->participants()->where('routing_order', 1)
        ->update(['status' => FormSubmissionParticipant::STATUS_COMPLETED]);

    $result = $this->service->advance($submission->id);

    expect($result['advanced'])->toBeTrue()
        ->and($result['completed'])->toBeFalse()
        ->and($result['due'])->toHaveCount(1)
        ->and($result['due'][0]->email)->toBe('b@example.com')
        ->and($submission->fresh()->current_routing_order)->toBe(2);
});

it('completes the flow when the last group is through', function () {
    makeStep();
    $submission = makeSubmission();
    $this->service->initiate($submission, $this->form->fresh());
    $submission->participants()->update(['status' => FormSubmissionParticipant::STATUS_COMPLETED]);

    $result = $this->service->advance($submission->id);

    expect($result['completed'])->toBeTrue();

    $submission->refresh();
    expect($submission->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
        ->and($submission->current_routing_order)->toBeNull()
        ->and($submission->routing_completed_at)->not->toBeNull();
});

it('never advances twice for one group', function () {
    // The classic silent bug: two approvers in a parallel group finish at the
    // same instant, both observe "I am the last one", and the flow skips a
    // step. Nobody notices until an unsigned contract is treated as executed.
    makeStep(['routing_order' => 1, 'assigned_email' => 'a@example.com']);
    makeStep(['routing_order' => 1, 'assigned_email' => 'b@example.com']);
    makeStep(['routing_order' => 2, 'assigned_email' => 'c@example.com']);
    makeStep(['routing_order' => 3, 'assigned_email' => 'd@example.com']);

    $submission = makeSubmission();
    $this->service->initiate($submission, $this->form->fresh());
    $submission->participants()->where('routing_order', 1)
        ->update(['status' => FormSubmissionParticipant::STATUS_COMPLETED]);

    $first = $this->service->advance($submission->id);
    $second = $this->service->advance($submission->id);

    expect($first['advanced'])->toBeTrue()
        ->and($second['advanced'])->toBeFalse()
        ->and($submission->fresh()->current_routing_order)->toBe(2);
});

it('does not wait on a cc recipient', function () {
    // A cc recipient is emailed a copy and never asked for anything. Parking
    // the flow on someone with no button to press reads to the owner as an
    // unexplained stall.
    makeStep(['routing_order' => 1, 'action' => FormSigningStep::ACTION_CC,
        'assigned_email' => 'watcher@example.com']);
    makeStep(['routing_order' => 2, 'assigned_email' => 'signer@example.com']);

    $submission = makeSubmission();
    $this->service->initiate($submission, $this->form->fresh());

    // Initiation itself has to walk past the copy-only stage. advance() is
    // only ever called by a participant's decision, and a cc recipient never
    // makes one — so parking here would strand the chain with nothing able to
    // unstick it.
    expect($submission->fresh()->current_routing_order)->toBe(2);
});

it('refuses to advance a flow that is no longer running', function () {
    makeStep();
    $submission = makeSubmission();
    $this->service->initiate($submission, $this->form->fresh());
    $submission->participants()->update(['status' => FormSubmissionParticipant::STATUS_COMPLETED]);

    $this->service->cancel($submission->fresh());

    expect($this->service->advance($submission->id)['advanced'])->toBeFalse()
        ->and($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_CANCELLED);
});

it('ignores participants belonging to an earlier revision', function () {
    makeStep();
    $submission = makeSubmission();
    $this->service->initiate($submission, $this->form->fresh());

    // Roll the flow forward a revision, leaving the old rows behind as the
    // record of what the first pass approved.
    $submission->participants()->update(['status' => FormSubmissionParticipant::STATUS_SUPERSEDED]);
    $submission->update(['revision' => 1]);
    $submission->participants()->create([
        'revision' => 1,
        'routing_order' => 1,
        'action' => FormSigningStep::ACTION_SIGN,
        'status' => FormSubmissionParticipant::STATUS_PENDING,
        'email' => 'again@example.com',
    ]);

    expect($this->service->advance($submission->id)['advanced'])->toBeFalse();
});

/*
| Cancellation
*/

it('kills every outstanding link on cancel', function () {
    // Someone mid-way through signing a cancelled document has to be stopped
    // now, not whenever their link would have lapsed.
    makeStep(['routing_order' => 1, 'assigned_email' => 'a@example.com']);
    makeStep(['routing_order' => 2, 'assigned_email' => 'b@example.com']);

    $submission = makeSubmission();
    $due = $this->service->initiate($submission, $this->form->fresh());

    // Links are minted when someone is invited, not up front, so only the
    // stage actually in play holds one.
    foreach ($due as $participant) {
        $this->service->issueTokenFor($participant);
    }

    expect($submission->participants()->whereNotNull('access_token_hash')->count())->toBe(1);

    expect($this->service->cancel($submission->fresh()))->toBeTrue()
        ->and($submission->participants()->whereNotNull('access_token_hash')->count())->toBe(0)
        ->and($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_CANCELLED)
        ->and($submission->fresh()->current_routing_order)->toBeNull();
});

it('cancels only once', function () {
    makeStep();
    $submission = makeSubmission();
    $this->service->initiate($submission, $this->form->fresh());

    expect($this->service->cancel($submission->fresh()))->toBeTrue()
        ->and($this->service->cancel($submission->fresh()))->toBeFalse();
});

it('leaves a submission with no flow untouched', function () {
    $submission = makeSubmission();

    expect($this->service->cancel($submission))->toBeFalse()
        ->and($submission->fresh()->routing_status)->toBeNull();
});

/*
| Starting only when the response is worth routing
*/

function startCondition(array $overrides = []): array
{
    return [
        'operatorIdentifier' => 'and',
        'children' => [
            [
                'identifier' => 'q',
                'value' => array_merge([
                    'operator' => 'is_not_empty',
                    'property_meta' => ['id' => 'q', 'type' => 'text'],
                    'value' => true,
                ], $overrides),
            ],
        ],
    ];
}

it('routes everything when the owner set no start rule', function () {
    makeStep();

    expect($this->service->shouldInitiate($this->form->fresh(), false, ['q' => 'anything']))->toBeTrue()
        ->and($this->service->shouldInitiate($this->form->fresh(), false, []))->toBeTrue();
});

it('only starts a flow when the owner start rule holds', function () {
    // Not every response needs a manager. Routing the ones that do not buries
    // the ones that do, and bills for signatures nobody asked for.
    makeStep();
    $this->form->update([
        'signing_flow_settings' => ['start_conditions' => startCondition()],
    ]);

    expect($this->service->shouldInitiate($this->form->fresh(), false, ['q' => 'filled in']))->toBeTrue()
        ->and($this->service->shouldInitiate($this->form->fresh(), false, ['q' => '']))->toBeFalse()
        ->and($this->service->shouldInitiate($this->form->fresh(), false, []))->toBeFalse();
});

it('compares a start rule against a value, not just whether it was answered', function () {
    makeStep();
    $this->form->update([
        'signing_flow_settings' => ['start_conditions' => startCondition([
            'operator' => 'equals',
            'value' => 'yes',
        ])],
    ]);

    expect($this->service->shouldInitiate($this->form->fresh(), false, ['q' => 'yes']))->toBeTrue()
        ->and($this->service->shouldInitiate($this->form->fresh(), false, ['q' => 'no']))->toBeFalse();
});

it('keeps routing while a start rule is still being written', function () {
    // The builder saves a condition the moment a field is picked, before the
    // author types a value. Treating that as "false" would silently stop
    // routing every response the moment somebody clicked into the builder.
    makeStep();
    $this->form->update([
        'signing_flow_settings' => ['start_conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [
                ['identifier' => 'q', 'value' => ['operator' => 'equals', 'property_meta' => ['id' => 'q', 'type' => 'text']]],
            ],
        ]],
    ]);

    expect($this->service->shouldInitiate($this->form->fresh(), false, ['q' => 'anything']))->toBeTrue();
});

it('leaves an empty rule tree meaning everything routes', function () {
    makeStep();
    $this->form->update(['signing_flow_settings' => ['start_conditions' => []]]);

    expect($this->service->shouldInitiate($this->form->fresh(), false, ['q' => 'x']))->toBeTrue();
});

/*
| A stored rule must never cost somebody their answers
*/

it('routes rather than exploding when the stored rule cannot be read', function () {
    // shouldInitiate() runs inside the transaction that stores the response,
    // on the public submission path. An unreadable rule throwing there rolls
    // the submission back: the respondent gets a 500 and their answers are
    // gone, on every submission, until somebody notices.
    makeStep();
    $this->form->update([
        'signing_flow_settings' => ['start_conditions' => [
            'operatorIdentifier' => 'xor',
            'children' => [
                ['identifier' => 'q', 'value' => [
                    'operator' => 'equals',
                    'property_meta' => ['id' => 'q', 'type' => 'text'],
                    'value' => 'yes',
                ]],
            ],
        ]],
    ]);

    expect(fn () => $this->service->shouldInitiate($this->form->fresh(), false, ['q' => 'yes']))
        ->not->toThrow(\Throwable::class);

    expect($this->service->shouldInitiate($this->form->fresh(), false, ['q' => 'yes']))->toBeTrue();
});

it('does not charge the quota for a chain the start rule will not run', function () {
    // The reservation happens at the door, before the rule is evaluated.
    // Charging for a chain that never starts refuses exactly the responses
    // the owner wrote the rule to let through cheaply.
    makeStep(['action' => FormSigningStep::ACTION_SIGN]);
    $this->form->update([
        'properties' => [['id' => 'q', 'type' => 'text', 'name' => 'Q']],
        'signing_flow_settings' => ['start_conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [
                ['identifier' => 'q', 'value' => [
                    'operator' => 'equals',
                    'property_meta' => ['id' => 'q', 'type' => 'text'],
                    'value' => 'route me',
                ]],
            ],
        ]],
    ]);

    $form = $this->form->fresh();

    expect(SigningFlowService::meteredDocumentCount($form, false, ['q' => 'route me']))->toBe(1)
        ->and(SigningFlowService::meteredDocumentCount($form, false, ['q' => 'anything else']))->toBe(0);
});
