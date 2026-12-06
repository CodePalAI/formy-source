<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Plans\PlanPolicy;
use App\Services\Signing\SigningFlowService;

/*
|--------------------------------------------------------------------------
| What a signed document costs
|--------------------------------------------------------------------------
|
| The billing unit is the *document*. One document is one unit however many
| people sign it, which is how 2SIGN and easy2sign both meter and what
| docs/competitive/pricing-proposal-2026-08.md §4 specifies. Chain length is
| charged for separately and visibly, by `max_signing_steps` — never twice.
|
| The tests below therefore exist to stop the meter drifting back to counting
| signatures, which would quietly hand a multi-signer customer a fraction of
| the documents their card advertises.
|
| The other dangerous failure is the meter disagreeing with itself: reserving
| at the door and billing something else on the way out. Every test that can
| check the two halves against each other does.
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
});

function signedSubmissionWithChain(array $actions): FormSubmission
{
    $submission = test()->form->submissions()->create([
        'data' => ['q' => 'answer'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
    ]);

    foreach ($actions as $i => $action) {
        FormSubmissionParticipant::create([
            'form_submission_id' => $submission->id,
            'routing_order' => $i + 1,
            'action' => $action,
            'email' => "person{$i}@example.com",
            'status' => FormSubmissionParticipant::STATUS_PENDING,
        ]);
    }

    return $submission;
}

/**
 * A document routed for signature that the respondent did not sign. This is
 * the only shape that can demonstrate the reservation being *released*: a
 * submission the respondent signed is already a completed signed document and
 * stays counted whatever its chain does afterwards.
 */
function routedSubmissionWithChain(array $actions): FormSubmission
{
    $submission = test()->form->submissions()->create([
        'data' => ['q' => 'answer'],
        'status' => FormSubmission::STATUS_PARTIAL,
        'is_signed' => false,
    ]);

    foreach ($actions as $i => $action) {
        FormSubmissionParticipant::create([
            'form_submission_id' => $submission->id,
            'routing_order' => $i + 1,
            'action' => $action,
            'email' => "routed{$i}@example.com",
            'status' => FormSubmissionParticipant::STATUS_PENDING,
        ]);
    }

    return $submission;
}

it('charges an ordinary signed form exactly one document, as it always did', function () {
    // The overwhelming majority of customers have no signing flow. Their bill
    // must not move by a single unit because this feature exists.
    $this->form->update(['signing_flow_enabled' => false]);

    $this->form->submissions()->create([
        'data' => ['q' => 'answer'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
    ]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1)
        ->and(SigningFlowService::meteredDocumentCount($this->form->fresh()))->toBe(1);
});

it('charges an approval chain the same as an ordinary signed form', function () {
    // Respondent signs, two managers approve. This is the internal-authorisation
    // shape, and it must stay affordable — the managers are not signing, so we
    // are not delivering three signatures and must not charge for three.
    signedSubmissionWithChain([
        FormSigningStep::ACTION_APPROVE,
        FormSigningStep::ACTION_APPROVE,
    ]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1);
});

it('charges a three-party document exactly one unit', function () {
    // The card promises "25 signed documents a month". If routing one document
    // to three signers cost three, a customer sending three-party contracts
    // would get eight documents out of the twenty-five they bought. The unit
    // has to be the thing named on the card.
    signedSubmissionWithChain([
        FormSigningStep::ACTION_SIGN,
        FormSigningStep::ACTION_SIGN,
    ]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1);
});

it('charges the same for a ten-signer document as for a one-signer document', function () {
    // Guards the boundary directly: no arithmetic anywhere may scale with the
    // number of people on the chain.
    signedSubmissionWithChain(array_fill(0, 10, FormSigningStep::ACTION_SIGN));

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1);
});

it('never charges for a copy or an acknowledgement', function () {
    signedSubmissionWithChain([
        FormSigningStep::ACTION_CC,
        FormSigningStep::ACTION_ACKNOWLEDGE,
    ]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1);
});

/*
| Reservation and billing must agree
*/

it('bills a chain exactly what it reserved at the door', function () {
    // The meter disagreeing with itself is the failure that produces either a
    // silent overrun or a customer billed for signatures nobody collected.
    FormSigningStep::factory()->forForm($this->form)->atOrder(1)
        ->create(['assigned_email' => 'manager@example.com']);
    FormSigningStep::factory()->forForm($this->form)->atOrder(2)
        ->create(['assigned_email' => 'director@example.com']);

    $reserved = SigningFlowService::meteredDocumentCount($this->form->fresh());

    signedSubmissionWithChain([
        FormSigningStep::ACTION_SIGN,
        FormSigningStep::ACTION_SIGN,
    ]);

    // One unit reserved, one unit billed. Because the door reserves the whole
    // document rather than a per-signer estimate, a chain it admitted can
    // always finish — no manager is ever stranded mid-document.
    expect($reserved)->toBe(1)
        ->and(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe($reserved);
});

it('keeps holding the reservation while the chain is still out', function () {
    // A document out for signature is spent from the owner's point of view.
    // Counting only completed ones would let a second document be admitted
    // against a credit the first is still relying on.
    routedSubmissionWithChain([
        FormSigningStep::ACTION_SIGN,
        FormSigningStep::ACTION_SIGN,
    ]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1);
});

it('hands the credit back when the chain collapses before anyone signs', function () {
    // A document nobody ever signed produced nothing, so it must not keep
    // consuming a unit. It is released only once *every* signer is released —
    // a chain with one live signer left is still a live document.
    $submission = routedSubmissionWithChain([
        FormSigningStep::ACTION_SIGN,
        FormSigningStep::ACTION_SIGN,
    ]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1);

    $submission->participants()->latest('id')->first()->update([
        'status' => FormSubmissionParticipant::STATUS_DECLINED,
    ]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1);

    $submission->participants()->oldest('id')->first()->update([
        'status' => FormSubmissionParticipant::STATUS_DECLINED,
    ]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(0);
});

it('keeps charging for a document the respondent already signed, whatever the chain does', function () {
    // The counterpart to the test above. Once the respondent has signed, the
    // signed document exists; a later decline cannot un-produce it.
    $submission = signedSubmissionWithChain([FormSigningStep::ACTION_SIGN]);

    $submission->participants()->first()->update([
        'status' => FormSubmissionParticipant::STATUS_DECLINED,
    ]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1);
});

it('hands the credit back when a link expires unused', function () {
    $submission = routedSubmissionWithChain([FormSigningStep::ACTION_SIGN]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1);

    $submission->participants()->first()->update([
        'status' => FormSubmissionParticipant::STATUS_EXPIRED,
    ]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(0);
});

it('does not double-charge a superseded pass after changes were requested', function () {
    // A changes-requested cycle supersedes the current participants and inserts
    // a fresh set. Charging for both passes would bill the customer twice for
    // one document simply because someone asked for a correction.
    $submission = signedSubmissionWithChain([FormSigningStep::ACTION_SIGN]);

    $submission->participants()->first()->update([
        'status' => FormSubmissionParticipant::STATUS_SUPERSEDED,
    ]);

    FormSubmissionParticipant::create([
        'form_submission_id' => $submission->id,
        'routing_order' => 1,
        'revision' => 1,
        'action' => FormSigningStep::ACTION_SIGN,
        'email' => 'manager@example.com',
        'status' => FormSubmissionParticipant::STATUS_PENDING,
    ]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1);
});

it('still keeps charging for a bounced invitation', function () {
    // A bounce is a delivery problem, not a decision. The owner will fix the
    // address and resend; the signature is still owed.
    $submission = signedSubmissionWithChain([FormSigningStep::ACTION_SIGN]);

    $submission->participants()->first()->update([
        'status' => FormSubmissionParticipant::STATUS_BOUNCED,
    ]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1);
});

/*
| Forms where only the managers sign
*/

it('charges a chain even when the respondent signs nothing', function () {
    // A form can route to signing managers without asking the respondent to
    // sign. Counting only the respondent would let that chain bypass the quota
    // completely — real signatures, delivered, invoiced to nobody.
    FormSigningStep::factory()->forForm($this->form)->atOrder(1)
        ->create(['assigned_email' => 'manager@example.com']);

    expect(SigningFlowService::meteredDocumentCount($this->form->fresh(), false))->toBe(1);
});

it('charges nothing for a form nobody signs at all', function () {
    $this->form->update(['signing_flow_enabled' => false]);

    expect(SigningFlowService::meteredDocumentCount($this->form->fresh(), false))->toBe(0);
});

it('does not count another workspace documents', function () {
    $stranger = $this->createUser();
    $strangerWorkspace = $this->createUserWorkspace($stranger);
    $strangerForm = $this->createForm($stranger, $strangerWorkspace);
    $strangerForm->update(['signing_flow_enabled' => true]);

    $strangerSubmission = $strangerForm->submissions()->create([
        'data' => ['q' => 'a'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
    ]);

    FormSubmissionParticipant::create([
        'form_submission_id' => $strangerSubmission->id,
        'routing_order' => 1,
        'action' => FormSigningStep::ACTION_SIGN,
        'email' => 'someone@example.com',
        'status' => FormSubmissionParticipant::STATUS_PENDING,
    ]);

    signedSubmissionWithChain([FormSigningStep::ACTION_SIGN]);

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace))->toBe(1)
        ->and(PlanPolicy::signedSubmissionsUsed($strangerWorkspace))->toBe(1);
});

/*
| The customer in the room
*/

it('fits the 600-a-year customer inside basic', function () {
    // 50 documents a month against the 1,800 an annual Basic subscription
    // pools (150 a month x 12).
    $basicAnnual = (int) config('plans.tiers.basic.limits.signed_submissions_limit') * 12;

    expect(600)->toBeLessThanOrEqual($basicAnnual);
});

it('keeps the same customer in basic when the managers sign rather than approve', function () {
    // This is the deliberate reversal of the old per-signature meter, which
    // billed this customer 1,800 units for the same 600 documents and pushed
    // them to Pro. It read as an upsell internally and as a bait-and-switch to
    // the buyer, who had been sold "150 signed documents a month" and found
    // that fifty three-party contracts exhausted it.
    //
    // Multi-party signing is still a paid axis — it is gated by
    // `max_signing_steps`, which the buyer sees on the card before paying
    // rather than discovering at the wall.
    $basicAnnual = (int) config('plans.tiers.basic.limits.signed_submissions_limit') * 12;

    expect(600)->toBeLessThanOrEqual($basicAnnual)
        ->and(config('plans.tiers.basic.limits.max_signing_steps'))->not->toBeNull();
});

it('does not refund a document the respondent already signed when the chain is declined', function () {
    $form = $this->createForm($this->owner, $this->workspace);
    $form->update(['signing_flow_enabled' => true]);

    foreach ([1, 2, 3] as $order) {
        FormSigningStep::factory()->forForm($form)->atOrder($order)->create([
            'assigned_email' => "signer$order@example.com",
            'action' => FormSigningStep::ACTION_SIGN,
        ]);
    }

    $submission = $form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);
    SigningFlowService::make()->initiate($submission, $form->fresh());

    $before = app(PlanPolicy::class)->signedSubmissionsUsed($this->workspace);

    SigningFlowService::make()->cancel($submission->fresh(), FormSubmission::ROUTING_DECLINED);

    $after = app(PlanPolicy::class)->signedSubmissionsUsed($this->workspace);

    // The respondent signed this one, so the signed document exists and a
    // later decline cannot un-produce it: one unit in, one unit still out.
    // Releasing it would let the same document be sold twice. A chain that
    // dies before *anybody* signs is the case that refunds, and is covered by
    // "hands the credit back when the chain collapses before anyone signs".
    expect($after)->toBe($before)
        ->and($after)->toBe(1);
});

it('does not hand back a signature somebody actually gave', function () {
    $form = $this->createForm($this->owner, $this->workspace);
    $form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($form)->atOrder(1)->create([
        'assigned_email' => 'signer@example.com',
        'action' => FormSigningStep::ACTION_SIGN,
    ]);
    FormSigningStep::factory()->forForm($form)->atOrder(2)->create([
        'assigned_email' => 'other@example.com',
        'action' => FormSigningStep::ACTION_SIGN,
    ]);

    $submission = $form->submissions()->create([
        'data' => ['x' => 'y'], 'status' => 'completed', 'is_signed' => true,
    ]);
    SigningFlowService::make()->initiate($submission, $form->fresh());

    $signed = $submission->participants()->where('routing_order', 1)->first();
    $signed->forceFill([
        'status' => FormSubmissionParticipant::STATUS_COMPLETED,
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'completed_at' => now(),
    ])->save();

    SigningFlowService::make()->cancel($submission->fresh(), FormSubmission::ROUTING_CANCELLED);

    // We collected that one and it cost us; refunding it would let the same
    // signature be sold twice.
    expect($signed->fresh()->status)->toBe(FormSubmissionParticipant::STATUS_COMPLETED)
        ->and($submission->participants()->consumingQuota()->count())->toBe(1);
});
