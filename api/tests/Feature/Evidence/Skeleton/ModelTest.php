<?php

use App\Models\Evidence\EvidenceDelivery;
use App\Models\Evidence\EvidenceObject;
use App\Models\Evidence\EvidenceRequest;
use App\Models\Forms\FormSubmission;
use App\Models\User;

function evidenceSkeletonFormAndSubmission(): array
{
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace, [
        'signing_evidence_profile' => 'protected',
        'signing_signer_capacity' => 'organization_representative',
    ]);
    $submission = new FormSubmission([
        'data' => ['name' => 'Test'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $submission->form_id = $form->id;
    $submission->save();

    return [$workspace, $form, $submission];
}

it('persists models with uuid v7 ids casts and relations', function () {
    [$workspace, $form, $submission] = evidenceSkeletonFormAndSubmission();

    $request = EvidenceRequest::factory()->create([
        'workspace_id' => $workspace->id,
        'form_id' => $form->id,
        'form_submission_id' => $submission->id,
        'payer' => ['plan' => 'lite'],
        'attention_detail' => ['reason' => 'test'],
        'next_attempt_at' => now(),
    ]);
    $object = EvidenceObject::factory()->create(['evidence_request_id' => $request->id, 'receipt' => ['ok' => true]]);
    $delivery = EvidenceDelivery::factory()->create(['evidence_request_id' => $request->id]);

    expect(substr($request->id, 14, 1))->toBe('7')
        ->and($request->payer)->toBe(['plan' => 'lite'])
        ->and($request->next_attempt_at)->toBeInstanceOf(Carbon\CarbonImmutable::class)
        ->and($request->form->is($form))->toBeTrue()
        ->and($request->submission->is($submission))->toBeTrue()
        ->and($request->workspace->is($workspace))->toBeTrue()
        ->and($request->objects()->first()->is($object))->toBeTrue()
        ->and($request->deliveries()->first()->is($delivery))->toBeTrue()
        ->and($submission->evidenceRequest->is($request))->toBeTrue();
});

it('compare-and-set transitions only from the observed status and lock token', function () {
    [$workspace, $form, $submission] = evidenceSkeletonFormAndSubmission();
    $request = EvidenceRequest::factory()->create([
        'workspace_id' => $workspace->id,
        'form_id' => $form->id,
        'form_submission_id' => $submission->id,
        'status' => EvidenceRequest::STATUS_PROCESSING,
        'lock_token' => 'token-1',
    ]);

    expect($request->transitionTo(EvidenceRequest::STATUS_APPROVAL_RECORDED, EvidenceRequest::STATUS_VALIDATING))->toBeFalse()
        ->and($request->transitionTo(EvidenceRequest::STATUS_PROCESSING, EvidenceRequest::STATUS_VALIDATING, ['manifest_digest' => 'sha-256:' . str_repeat('e', 64)]))->toBeTrue()
        ->and($request->status)->toBe(EvidenceRequest::STATUS_VALIDATING);

    $stale = $request->replicate();
    $stale->exists = true;
    $stale->id = $request->id;
    $stale->lock_token = 'old-token';

    expect($stale->transitionTo(EvidenceRequest::STATUS_VALIDATING, EvidenceRequest::STATUS_PRESERVING))->toBeFalse();
});

it('claims atomically so a concurrent claim fails', function () {
    [$workspace, $form, $submission] = evidenceSkeletonFormAndSubmission();
    $request = EvidenceRequest::factory()->create([
        'workspace_id' => $workspace->id,
        'form_id' => $form->id,
        'form_submission_id' => $submission->id,
        'status' => EvidenceRequest::STATUS_APPROVAL_RECORDED,
        'locked_until' => null,
    ]);

    $first = $request->claim();
    $second = EvidenceRequest::find($request->id)->claim();

    expect($first)->toBeString()
        ->and($second)->toBeNull()
        ->and($request->fresh()->lock_token)->toBe($first);
});
