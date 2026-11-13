<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\BulkSend\BulkSendService;
use App\Services\Signature\SignatureEvidenceIntegrity;
use App\Services\Signing\SigningFlowService;

/*
|--------------------------------------------------------------------------
| Optional signing steps
|--------------------------------------------------------------------------
|
| One form serves documents with a different number of signers: a step whose
| address comes from an answer can be marked optional, and a document whose
| answer is left blank simply has one signer fewer. A typo is never "blank" —
| it still refuses the whole flow, so a mistyped address cannot silently drop
| the person it was meant for.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'signing.evidence_secret' => 'base64:' . base64_encode(str_repeat('o', 32)),
        'signing.evidence_previous_secrets' => [],
    ]);

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'properties' => [
            ['id' => 'owner_1', 'type' => 'email', 'name' => 'Owner 1 email'],
            ['id' => 'owner_2', 'type' => 'email', 'name' => 'Owner 2 email'],
            ['id' => 'owner_3', 'type' => 'email', 'name' => 'Owner 3 email'],
            ['id' => 'notes', 'type' => 'text', 'name' => 'Notes'],
        ],
    ]);
    $this->form->update(['signing_flow_enabled' => true]);
});

function optOwnerStep(int $order, string $fieldId, bool $optional = false, array $attributes = []): FormSigningStep
{
    $factory = FormSigningStep::factory()->forForm(test()->form)->atOrder($order)->fromField($fieldId);

    if ($optional) {
        $factory = $factory->optional();
    }

    return $factory->create(array_merge([
        'action' => FormSigningStep::ACTION_SIGN,
        'label' => 'Owner ' . substr($fieldId, -1),
    ], $attributes));
}

function optStepsSubmission(array $data): FormSubmission
{
    return test()->form->submissions()->create([
        'data' => $data,
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
}

function optStartFlow(FormSubmission $submission): array
{
    return SigningFlowService::make()->initiate($submission, test()->form->fresh());
}

function optCompleteStage(FormSubmission $submission, int $order): array
{
    $submission->participants()
        ->where('revision', $submission->fresh()->revision)
        ->where('routing_order', $order)
        ->update(['status' => FormSubmissionParticipant::STATUS_COMPLETED]);

    return SigningFlowService::make()->advance($submission->id);
}

function optStepsPayload(array $steps): array
{
    return [
        'signing_flow_enabled' => true,
        'steps' => $steps,
        'expected_revision' => test()->form->fresh()->definition_revision,
    ];
}

dataset('blank optional answers', [
    'missing' => [null, false],
    'null' => [null, true],
    'empty string' => ['', true],
    'whitespace' => ['   ', true],
    'direction mark' => ["\u{200F}", true],
    'non-breaking space' => ["\u{00A0}", true],
]);

it('skips an optional step whose address answer is blank', function (?string $value, bool $present) {
    optOwnerStep(1, 'owner_1');
    $optional = optOwnerStep(2, 'owner_2', optional: true);

    $data = ['owner_1' => 'first@example.com'];
    if ($present) {
        $data['owner_2'] = $value;
    }
    $submission = optStepsSubmission($data);

    $due = optStartFlow($submission);

    $submission->refresh();
    expect($due)->toHaveCount(1)
        ->and($due[0]->email)->toBe('first@example.com')
        ->and($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($submission->participants()->count())->toBe(1);

    $skips = $submission->meta['signing_skipped_steps']['0'];
    expect($skips)->toHaveCount(1)
        ->and($skips[0]['step_id'])->toBe($optional->id)
        ->and($skips[0]['routing_order'])->toBe(2)
        ->and($skips[0]['field_id'])->toBe('owner_2')
        ->and($skips[0]['action'])->toBe(FormSigningStep::ACTION_SIGN)
        ->and($skips[0]['reason'])->toBe('optional_field_empty')
        ->and($skips[0]['skipped_at'])->toBeString();
})->with('blank optional answers');

it('refuses the whole flow when an optional step carries a mistyped address', function () {
    optOwnerStep(1, 'owner_1');
    optOwnerStep(2, 'owner_2', optional: true);

    $submission = optStepsSubmission([
        'owner_1' => 'first@example.com',
        'owner_2' => 'second@example',
    ]);

    expect(optStartFlow($submission))->toBe([]);

    $submission->refresh();
    expect($submission->routing_status)->toBeNull()
        ->and($submission->participants()->count())->toBe(0)
        ->and($submission->meta['signing_skipped_steps'] ?? null)->toBeNull();
});

it('still refuses a required step whose address answer is blank', function () {
    optOwnerStep(1, 'owner_1');
    optOwnerStep(2, 'owner_2');

    $submission = optStepsSubmission(['owner_1' => 'first@example.com', 'owner_2' => '  ']);

    expect(optStartFlow($submission))->toBe([])
        ->and($submission->fresh()->participants()->count())->toBe(0);
});

it('moves straight past a stage whose only step was skipped', function () {
    optOwnerStep(1, 'owner_1');
    optOwnerStep(2, 'owner_2', optional: true);
    FormSigningStep::factory()->forForm($this->form)->atOrder(3)
        ->create(['assigned_email' => 'office@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);

    $submission = optStepsSubmission(['owner_1' => 'first@example.com', 'owner_2' => '']);
    optStartFlow($submission);

    ['advanced' => $advanced, 'completed' => $completed, 'due' => $due] = optCompleteStage($submission, 1);

    expect($advanced)->toBeTrue()
        ->and($completed)->toBeFalse()
        ->and(collect($due)->pluck('email')->all())->toBe(['office@example.com'])
        ->and($submission->fresh()->current_routing_order)->toBe(3);
});

it('keeps a parallel stage going with the signers who remain', function () {
    optOwnerStep(1, 'owner_1');
    optOwnerStep(1, 'owner_2', optional: true);
    optOwnerStep(1, 'owner_3', optional: true);

    $submission = optStepsSubmission([
        'owner_1' => 'first@example.com',
        'owner_2' => '',
        'owner_3' => 'third@example.com',
    ]);

    $due = optStartFlow($submission);

    expect(collect($due)->pluck('email')->sort()->values()->all())
        ->toBe(['first@example.com', 'third@example.com'])
        ->and($submission->fresh()->meta['signing_skipped_steps']['0'])->toHaveCount(1);

    ['completed' => $completed] = optCompleteStage($submission, 1);

    expect($completed)->toBeTrue()
        ->and($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED);
});

it('completes a round in which every optional step was skipped', function () {
    optOwnerStep(1, 'owner_1');
    optOwnerStep(2, 'owner_2', optional: true);
    optOwnerStep(3, 'owner_3', optional: true);

    $submission = optStepsSubmission(['owner_1' => 'only@example.com']);

    $due = optStartFlow($submission);
    expect($due)->toHaveCount(1)
        ->and($submission->fresh()->meta['signing_skipped_steps']['0'])->toHaveCount(2);

    ['completed' => $completed] = optCompleteStage($submission, 1);

    expect($completed)->toBeTrue()
        ->and($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED);
});

it('does not start a round in which every signer was optional and left blank', function () {
    optOwnerStep(1, 'owner_2', optional: true);
    FormSigningStep::factory()->forForm($this->form)->atOrder(2)->cc()
        ->create(['assigned_email' => 'archive@example.com']);

    $submission = optStepsSubmission(['owner_1' => 'first@example.com', 'owner_2' => '']);

    expect(optStartFlow($submission))->toBe([]);

    $submission->refresh();
    expect($submission->routing_status)->toBeNull()
        ->and($submission->participants()->count())->toBe(0);
});

it('plans the same chain that a real start creates', function () {
    optOwnerStep(1, 'owner_1');
    optOwnerStep(1, 'owner_2', optional: true);
    optOwnerStep(2, 'owner_3', optional: true);
    FormSigningStep::factory()->forForm($this->form)->atOrder(3)->cc()
        ->create(['assigned_email' => 'archive@example.com']);

    $data = ['owner_1' => 'First@Example.com ', 'owner_2' => '', 'owner_3' => 'third@example.com'];
    $plan = SigningFlowService::make()->planRecipients($this->form->fresh(), $data);

    $submission = optStepsSubmission($data);
    optStartFlow($submission);

    $willSend = collect($plan)->where('status', 'will_send');
    $created = $submission->fresh()->participants()->orderBy('routing_order')->orderBy('id')->get();

    expect(collect($plan)->pluck('status')->all())->toBe(['will_send', 'skipped', 'will_send', 'will_send'])
        ->and($willSend->pluck('email')->values()->all())->toBe($created->pluck('email')->all())
        ->and($willSend->pluck('routing_order')->values()->all())->toBe($created->pluck('routing_order')->all())
        ->and(collect($submission->fresh()->meta['signing_skipped_steps']['0'])->pluck('step_id')->all())
        ->toBe(collect($plan)->where('status', 'skipped')->pluck('step_id')->values()->all());
});

it('plans an error rather than a skip for a mistyped optional address', function () {
    optOwnerStep(1, 'owner_1');
    optOwnerStep(2, 'owner_2', optional: true);
    optOwnerStep(3, 'owner_3');

    $plan = SigningFlowService::make()->planRecipients($this->form->fresh(), [
        'owner_1' => 'first@example.com',
        'owner_2' => 'not-an-address',
        'owner_3' => '',
    ]);

    expect($plan[1]['status'])->toBe('error')
        ->and($plan[1]['error_code'])->toBe('invalid_email')
        ->and($plan[2]['status'])->toBe('error')
        ->and($plan[2]['error_code'])->toBe('blank_field');
});

it('charges nothing for a document whose only signature step was skipped', function () {
    FormSigningStep::factory()->forForm($this->form)->atOrder(1)->approving()
        ->create(['assigned_email' => 'manager@example.com']);
    optOwnerStep(2, 'owner_2', optional: true);

    $form = $this->form->fresh();

    expect(SigningFlowService::meteredDocumentCount($form, false, ['owner_2' => '']))->toBe(0)
        ->and(SigningFlowService::meteredDocumentCount($form, false, ['owner_2' => 'signer@example.com']))->toBe(1)
        // Without answers nothing can be assumed skipped.
        ->and(SigningFlowService::meteredDocumentCount($form, false, null))->toBe(1)
        // The respondent's own signature is the document's unit regardless.
        ->and(SigningFlowService::meteredDocumentCount($form, true, ['owner_2' => '']))->toBe(1);
});

it('still charges one unit however many optional signers are filled in', function () {
    optOwnerStep(1, 'owner_1');
    optOwnerStep(2, 'owner_2', optional: true);
    optOwnerStep(3, 'owner_3', optional: true);

    $form = $this->form->fresh();

    expect(SigningFlowService::meteredDocumentCount($form, false, [
        'owner_1' => 'a@example.com', 'owner_2' => 'b@example.com', 'owner_3' => 'c@example.com',
    ]))->toBe(1)
        ->and(SigningFlowService::meteredDocumentCount($form, false, ['owner_1' => 'a@example.com']))->toBe(1);
});

it('recomputes skips when a corrected revision goes around again', function () {
    optOwnerStep(1, 'owner_1');
    optOwnerStep(2, 'owner_2', optional: true);

    $submission = optStepsSubmission(['owner_1' => 'first@example.com', 'owner_2' => 'second@example.com']);
    $due = optStartFlow($submission);
    expect($submission->fresh()->meta['signing_skipped_steps'] ?? null)->toBeNull();

    $service = SigningFlowService::make();
    expect($service->requestChanges($submission->fresh(), $due[0]))->toBeTrue();

    // The correction removes the second owner.
    $submission->refresh()->forceFill(['data' => ['owner_1' => 'first@example.com', 'owner_2' => '']])->save();
    $resumed = $service->resumeAfterChanges($submission->fresh());

    $submission->refresh();
    $current = $submission->participants()->where('revision', 1)->get();

    expect($resumed)->toHaveCount(1)
        ->and($submission->revision)->toBe(1)
        ->and($current)->toHaveCount(1)
        ->and($current->first()->email)->toBe('first@example.com')
        ->and($submission->meta['signing_skipped_steps']['1'])->toHaveCount(1)
        ->and($submission->meta['signing_skipped_steps']['1'][0]['routing_order'])->toBe(2);
});

it('brings a skipped signer back when the correction fills the answer in', function () {
    optOwnerStep(1, 'owner_1');
    optOwnerStep(2, 'owner_2', optional: true);

    $submission = optStepsSubmission(['owner_1' => 'first@example.com', 'owner_2' => '']);
    $due = optStartFlow($submission);
    expect($submission->fresh()->meta['signing_skipped_steps']['0'])->toHaveCount(1);

    $service = SigningFlowService::make();
    $service->requestChanges($submission->fresh(), $due[0]);
    $submission->refresh()->forceFill(['data' => ['owner_1' => 'first@example.com', 'owner_2' => 'second@example.com']])->save();
    $service->resumeAfterChanges($submission->fresh());

    $submission->refresh();
    $current = $submission->participants()->where('revision', 1)->orderBy('routing_order')->pluck('email')->all();

    expect($current)->toBe(['first@example.com', 'second@example.com'])
        ->and($submission->meta['signing_skipped_steps']['1'] ?? null)->toBeNull()
        // The first revision's record stays: it is what happened then.
        ->and($submission->meta['signing_skipped_steps']['0'])->toHaveCount(1);
});

it('seals the skipped steps into the form snapshot additively', function () {
    optOwnerStep(1, 'owner_1');
    optOwnerStep(2, 'owner_2', optional: true);

    $submission = optStepsSubmission(['owner_1' => 'first@example.com']);
    optStartFlow($submission);
    $submission->refresh();

    $sealed = $submission->meta['signing_form_snapshots']['0'];
    expect($sealed['skipped_steps'])->toHaveCount(1)
        ->and(SignatureEvidenceIntegrity::verifyFormSnapshot($submission, $sealed))->toBeTrue();

    // Editing the record of who was never asked breaks the seal.
    $tampered = $sealed;
    $tampered['skipped_steps'] = [];
    expect(SignatureEvidenceIntegrity::verifyFormSnapshot($submission, $tampered))->toBeFalse();

    // A record sealed before skips existed carries no skipped_steps key at all,
    // and still verifies byte-for-byte.
    $legacy = SignatureEvidenceIntegrity::sealFormSnapshot($submission, $this->form->fresh());
    expect($legacy)->not->toHaveKey('skipped_steps')
        ->and(SignatureEvidenceIntegrity::verifyFormSnapshot($submission, $legacy))->toBeTrue();
});

it('shows the owner which optional steps were skipped', function () {
    optOwnerStep(1, 'owner_1');
    optOwnerStep(2, 'owner_2', optional: true, attributes: ['label' => 'Second owner']);

    $submission = optStepsSubmission(['owner_1' => 'first@example.com']);
    optStartFlow($submission);

    $signing = $this->getJson(route('open.forms.submissions.show', [$this->form->id, $submission->id]))
        ->assertOk()->json('data.signing');

    expect($signing['skipped_steps'])->toHaveCount(1)
        ->and($signing['skipped_steps'][0]['label'])->toBe('Second owner')
        ->and($signing['skipped_steps'][0]['routing_order'])->toBe(2)
        ->and($signing['skipped_steps'][0]['reason'])->toBe('optional_field_empty')
        ->and($signing['skipped_steps'][0])->not->toHaveKey('field_id')
        ->and($signing['participants'])->toHaveCount(1)
        ->and($signing['participants'][0]['shared_email'])->toBeFalse();
});

it('lists skipped steps on the certificate, in order and with the reason', function () {
    optOwnerStep(1, 'owner_1');
    optOwnerStep(2, 'owner_2', optional: true, attributes: ['label' => 'Second owner']);
    optOwnerStep(3, 'owner_3', optional: true, attributes: ['label' => 'Third owner']);

    $submission = optStepsSubmission(['owner_1' => 'first@example.com']);
    optStartFlow($submission);

    $renderer = app(\App\Services\Pdf\SubmissionPdfRenderer::class);
    $method = new ReflectionMethod($renderer, 'buildSkippedSteps');
    $method->setAccessible(true);

    $rows = $method->invoke($renderer, $submission->fresh());
    expect($rows)->toHaveCount(2)
        ->and(array_column($rows, 'label'))->toBe(['Second owner', 'Third owner'])
        ->and(array_column($rows, 'reason'))->toBe(['optional_field_empty', 'optional_field_empty'])
        ->and($rows[0])->not->toHaveKey('field_id');

    // A certificate cut off at an earlier stage stops at the same place.
    expect($method->invoke($renderer, $submission->fresh(), 2))->toHaveCount(1)
        ->and($method->invoke($renderer, $submission->fresh(), 1))->toBeNull();

    // A document whose round skipped nothing prints no such section.
    $full = optStepsSubmission(['owner_1' => 'a@example.com', 'owner_2' => 'b@example.com', 'owner_3' => 'c@example.com']);
    optStartFlow($full);
    expect($method->invoke($renderer, $full->fresh()))->toBeNull();
});

it('counts invitation slots up to the first stage somebody must act on', function () {
    $bulk = app(BulkSendService::class);

    optOwnerStep(1, 'owner_1', optional: true);
    optOwnerStep(2, 'owner_2');
    expect($bulk->invitationSlotsPerRecipient($this->form->fresh()))->toBe(2);

    $this->form->signingSteps()->delete();
    optOwnerStep(1, 'owner_1');
    optOwnerStep(2, 'owner_2', optional: true);
    expect($bulk->invitationSlotsPerRecipient($this->form->fresh()))->toBe(1);
});

describe('saving optional steps', function () {
    it('refuses to make a fixed-address step optional', function () {
        $this->putJson(route('open.forms.signing-steps.update', $this->form->id), optStepsPayload([
            ['routing_order' => 1, 'action' => 'sign', 'assignment_mode' => 'from_field', 'assigned_field_id' => 'owner_1'],
            ['routing_order' => 2, 'action' => 'sign', 'assignment_mode' => 'fixed', 'assigned_email' => 'office@example.com', 'is_optional' => true],
        ]))->assertStatus(422)->assertJsonValidationErrors(['steps.1.is_optional']);
    });

    it('refuses a round with no required signer or approver', function () {
        $this->putJson(route('open.forms.signing-steps.update', $this->form->id), optStepsPayload([
            ['routing_order' => 1, 'action' => 'sign', 'assignment_mode' => 'from_field', 'assigned_field_id' => 'owner_1', 'is_optional' => true],
            ['routing_order' => 2, 'action' => 'cc', 'assignment_mode' => 'fixed', 'assigned_email' => 'archive@example.com'],
        ]))->assertStatus(422)->assertJsonValidationErrors(['steps']);
    });

    it('saves and reads back an optional step', function () {
        $this->putJson(route('open.forms.signing-steps.update', $this->form->id), optStepsPayload([
            ['routing_order' => 1, 'action' => 'sign', 'assignment_mode' => 'from_field', 'assigned_field_id' => 'owner_1'],
            ['routing_order' => 2, 'action' => 'sign', 'assignment_mode' => 'from_field', 'assigned_field_id' => 'owner_2', 'is_optional' => true],
            ['routing_order' => 3, 'action' => 'cc', 'assignment_mode' => 'from_field', 'assigned_field_id' => 'owner_3', 'is_optional' => true],
        ]))->assertOk();

        $steps = $this->getJson(route('open.forms.signing-steps.index', $this->form->id))
            ->assertOk()->json('steps');

        expect(collect($steps)->pluck('is_optional')->all())->toBe([false, true, true])
            ->and($this->form->signingSteps()->where('is_optional', true)->count())->toBe(2);
    });
});
