<?php

use App\Jobs\Evidence\RequestPlaneDeletion;
use App\Models\Evidence\EvidenceOutboxMessage;
use App\Services\Evidence\Copies\CopyTokenService;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Holds\HoldRegistry;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Evidence\Plane\PlaneException;
use App\Services\Evidence\Retention\EvidenceDeletion;
use App\Services\Evidence\Support\EvidenceActor;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Support\Evidence\H2cFixtures;

beforeEach(function () {
    config(['evidence.storage_disk' => 'local', 'evidence.staging_disk' => 'local']);
    Storage::fake('local');
});

function retentionSetup($test): array
{
    [$user, $workspace, $form] = H2cFixtures::userWorkspaceForm($test);
    $submission = H2cFixtures::submission($form, ['signature_evidence' => ['identity' => ['method' => 'email_otp', 'email' => 's@example.test']]]);
    $request = H2cFixtures::completedRequest($form, $submission);
    $token = app(CopyTokenService::class)->issueSession($request);
    Storage::disk('local')->put('evidence/staging/' . $request->id . '/object.txt', 'object');
    Storage::disk('local')->put('evidence/packages/' . $request->id . '/package.zip', 'package');
    $request->forceFill([
        'completion_payload' => '{"ok":true}',
        'manifest_attestation' => ['attestation' => 'manifest'],
        'inventory_proof' => ['proof' => true],
    ])->save();
    $request->objects()->create([
        'id' => (string) Illuminate\Support\Str::uuid7(),
        'role' => 'approval_input',
        'media_type' => 'application/json',
        'bytes' => 6,
        'digest' => Digest::of('object'),
        'disk' => 'local',
        'path' => 'evidence/staging/' . $request->id . '/object.txt',
        'plane_state' => 'staged',
    ]);

    return [$user, $workspace, $form, $submission, $request, $token];
}

it('I-19 revokes locally, tokens and queues one delete outbox row after submission delete', function () {
    [$user, , $form, $submission, $request, $token] = retentionSetup($this);
    $this->actingAs($user);

    $this->deleteJson("/open/forms/{$form->id}/submissions/{$submission->id}", [
        'expected_form_revision' => $form->fresh()->definition_revision,
        'expected_submission_revision' => $submission->fresh()->submission_revision,
    ])->assertOk();

    $request->refresh();
    expect($request->access_revoked_at)->not->toBeNull()
        ->and($request->completion_payload)->toBe('{"ok":true}')
        ->and(EvidenceOutboxMessage::query()->where('idempotency_key', 'delete:' . $request->id)->count())->toBe(1)
        ->and(EvidenceOutboxMessage::query()->first()->payload['reason_code'])->toBe('customer_deletion');
    $this->getJson("/evidence/copies/{$token}")->assertNotFound();
});

it('I-19 queues deletion only after outer commit and not after rollback', function () {
    [, , , , $request] = retentionSetup($this);
    $path = 'evidence/staging/' . $request->id . '/object.txt';

    DB::beginTransaction();
    app(EvidenceDeletion::class)->revoke($request, EvidenceActor::system('test'), 'customer_deletion');
    expect(Storage::disk('local')->exists($path))->toBeTrue();
    DB::rollBack();
    expect(Storage::disk('local')->exists($path))->toBeTrue();
    expect(EvidenceOutboxMessage::query()->where('idempotency_key', 'delete:' . $request->id)->exists())->toBeFalse();

    DB::beginTransaction();
    app(EvidenceDeletion::class)->revoke($request->refresh(), EvidenceActor::system('test'), 'customer_deletion');
    expect(Storage::disk('local')->exists($path))->toBeTrue();
    DB::commit();
    expect(Storage::disk('local')->exists($path))->toBeTrue()
        ->and(EvidenceOutboxMessage::query()->where('idempotency_key', 'delete:' . $request->id)->count())->toBe(1);
});

it('I-19 preserves evidence when customer deletion happens under a request hold', function () {
    [$user, , , , $request, $token] = retentionSetup($this);
    app(HoldRegistry::class)->place(['type' => 'request', 'ref' => $request->id], 'litigation', 'case', EvidenceActor::fromUser($user, 'owner'));

    app(EvidenceDeletion::class)->revoke($request, EvidenceActor::fromUser($user, 'owner'), 'customer_deletion');

    $request->refresh();
    expect($request->access_revoked_at)->not->toBeNull()
        ->and($request->completion_payload)->toBe('{"ok":true}')
        ->and($request->completion_jws)->toBe('header.payload.signature')
        ->and($request->manifest_attestation)->toBe(['attestation' => 'manifest'])
        ->and($request->delivery_attestation)->toBe(['attestation' => 'delivery'])
        ->and($request->inventory_proof)->toBe(['proof' => true])
        ->and($request->attention_reason)->toBe('deletion_preserved_by_hold')
        ->and(EvidenceOutboxMessage::query()->where('idempotency_key', 'delete:' . $request->id)->exists())->toBeFalse()
        ->and(Storage::disk('local')->exists('evidence/staging/' . $request->id . '/object.txt'))->toBeTrue()
        ->and(Storage::disk('local')->exists('evidence/packages/' . $request->id . '/package.zip'))->toBeTrue();
    $this->getJson("/evidence/copies/{$token}")->assertNotFound();
});

it('I-19 preserves evidence when customer deletion happens under a workspace hold', function () {
    [$user, $workspace, , , $request] = retentionSetup($this);
    app(HoldRegistry::class)->place(['type' => 'workspace', 'ref' => (string) $workspace->id], 'litigation', null, EvidenceActor::fromUser($user, 'owner'));

    app(EvidenceDeletion::class)->revoke($request, EvidenceActor::fromUser($user, 'owner'), 'customer_deletion');

    expect($request->refresh()->attention_reason)->toBe('deletion_preserved_by_hold')
        ->and($request->completion_jws)->toBe('header.payload.signature')
        ->and(EvidenceOutboxMessage::query()->where('idempotency_key', 'delete:' . $request->id)->exists())->toBeFalse()
        ->and(Storage::disk('local')->exists('evidence/staging/' . $request->id . '/object.txt'))->toBeTrue();
});

it('I-19 stops the deletion job when a hold is placed after revoke but before execution', function () {
    [$user, , , , $request] = retentionSetup($this);
    app(EvidenceDeletion::class)->revoke($request, EvidenceActor::fromUser($user, 'owner'), 'customer_deletion');
    $outbox = EvidenceOutboxMessage::query()->where('idempotency_key', 'delete:' . $request->id)->firstOrFail();
    app(HoldRegistry::class)->place(['type' => 'request', 'ref' => $request->id], 'litigation', null, EvidenceActor::fromUser($user, 'owner'));

    $plane = Mockery::mock(EvidencePlane::class);
    $plane->shouldNotReceive('requestDeletion');
    (new RequestPlaneDeletion($request->id, EvidenceActor::fromUser($user, 'owner'), 'customer_deletion', $outbox->id))
        ->handle($plane, app(EvidenceDeletion::class));

    expect($outbox->refresh()->processed_at)->not->toBeNull()
        ->and($request->refresh()->attention_reason)->toBe('deletion_preserved_by_hold')
        ->and($request->completion_jws)->toBe('header.payload.signature')
        ->and(Storage::disk('local')->exists('evidence/staging/' . $request->id . '/object.txt'))->toBeTrue();
});

it('I-19 an operator release reaches the app through the hold sync and sends the waiting deletion once', function () {
    // The sync mirrors every plane hold, so start from an empty in-memory plane.
    config(['evidence.fake_plane.state_path' => null]);
    app(FakeEvidencePlane::class)->reset();
    [$user, $workspace, , , $request] = retentionSetup($this);
    $actor = EvidenceActor::fromUser($user, 'owner');
    $registry = app(HoldRegistry::class);
    $hold = $registry->place(['type' => 'workspace', 'ref' => (string) $workspace->id], 'litigation', null, $actor);
    app(EvidenceDeletion::class)->revoke($request, $actor, 'customer_deletion');
    expect(EvidenceOutboxMessage::query()->where('idempotency_key', 'delete:' . $request->id)->exists())->toBeFalse();

    // G09 F1: only the owner's operator session releases a hold, on the plane itself.
    $changeRef = (string) Str::uuid();
    app(EvidencePlane::class)->releaseHold($hold->id, $actor, $changeRef);
    expect($hold->refresh()->released_at)->toBeNull();

    $registry->sync();
    $registry->sync();

    $outbox = EvidenceOutboxMessage::query()->where('idempotency_key', 'delete:' . $request->id)->first();
    expect($hold->refresh()->released_at)->not->toBeNull()
        ->and($hold->release_change_id)->toBe($changeRef)
        ->and(EvidenceOutboxMessage::query()->where('idempotency_key', 'delete:' . $request->id)->count())->toBe(1)
        ->and($outbox)->not->toBeNull();

    $plane = Mockery::mock(EvidencePlane::class);
    $plane->shouldReceive('requestDeletion')->once()->andReturn(['access_revoked_at' => now()->toISOString()]);
    (new RequestPlaneDeletion($request->id, $actor, 'customer_deletion', $outbox->id))->handle($plane, app(EvidenceDeletion::class));

    expect($request->refresh()->completion_jws)->toBeNull()
        ->and($outbox->refresh()->processed_at)->not->toBeNull()
        ->and(Storage::disk('local')->exists('evidence/staging/' . $request->id . '/object.txt'))->toBeFalse();
});

it('G09 F1 retries a deletion the plane refuses for a hold placed outside the console', function () {
    [$user, , , , $request] = retentionSetup($this);
    $actor = EvidenceActor::fromUser($user, 'owner');
    $plane = Mockery::mock(EvidencePlane::class);
    $plane->shouldReceive('requestDeletion')->once()->andThrow(new PlaneException(PlaneException::ERROR_CONFLICT, 'request is under a legal hold', 409, true));

    expect(fn () => (new RequestPlaneDeletion($request->id, $actor, 'customer_deletion'))->handle($plane, app(EvidenceDeletion::class)))
        ->toThrow(PlaneException::class);
    expect($request->refresh()->completion_jws)->not->toBeNull()
        ->and(Storage::disk('local')->exists('evidence/staging/' . $request->id . '/object.txt'))->toBeTrue();
});

it('I-19 revokes for form force-delete workspace delete and account delete with correct reasons', function () {
    [$user, $workspace, $form, , $request] = retentionSetup($this);
    $this->actingAs($user);
    $form->delete();
    $this->deleteJson("/open/forms/{$form->slug}/force", ['expected_revision' => $form->fresh()->definition_revision])->assertNoContent();
    expect(EvidenceOutboxMessage::query()->where('evidence_request_id', $request->id)->first()->payload['reason_code'])->toBe('customer_deletion');

    [$user2, $workspace2, $form2] = H2cFixtures::userWorkspaceForm($this);
    $submission2 = H2cFixtures::submission($form2, ['signature_evidence' => []]);
    $request2 = H2cFixtures::completedRequest($form2, $submission2);
    $this->createUserWorkspace($user2);
    $this->actingAs($user2);
    $this->deleteJson(route('open.workspaces.delete', $workspace2))->assertOk();
    expect(EvidenceOutboxMessage::query()->where('evidence_request_id', $request2->id)->first()->payload['reason_code'])->toBe('workspace_deletion');

    [$user3, , $form3] = H2cFixtures::userWorkspaceForm($this);
    $submission3 = H2cFixtures::submission($form3, ['signature_evidence' => []]);
    $request3 = H2cFixtures::completedRequest($form3, $submission3);
    app(\App\Services\Evidence\Retention\EvidenceDeletion::class)->revoke($request3, EvidenceActor::fromUser($user3, 'owner'), 'account_deletion');
    expect(EvidenceOutboxMessage::query()->where('evidence_request_id', $request3->id)->first()->payload['reason_code'])->toBe('account_deletion');
});

it('I-19 plane deletion job calls plane and treats not-found-before-plane as done only then', function () {
    [, , , , $request] = retentionSetup($this);
    $outbox = EvidenceOutboxMessage::query()->create([
        'topic' => 'evidence.request.delete',
        'evidence_request_id' => $request->id,
        'idempotency_key' => 'job:' . $request->id,
        'payload' => ['request_id' => $request->id, 'actor' => EvidenceActor::system('test'), 'reason_code' => 'customer_deletion'],
    ]);
    $plane = Mockery::mock(EvidencePlane::class);
    $plane->shouldReceive('requestDeletion')->once()->with($request->id, Mockery::type('array'), 'customer_deletion')->andReturn(['access_revoked_at' => now()->toISOString()]);
    app()->instance(EvidencePlane::class, $plane);
    (new RequestPlaneDeletion($request->id, EvidenceActor::system('test'), 'customer_deletion', $outbox->id))->handle($plane, app(EvidenceDeletion::class));
    expect($outbox->refresh()->processed_at)->not->toBeNull();

    [, , $form2] = H2cFixtures::userWorkspaceForm($this);
    $submission2 = H2cFixtures::submission($form2, ['signature_evidence' => []]);
    $prePlane = H2cFixtures::request($form2, $submission2);
    $outbox2 = EvidenceOutboxMessage::query()->create([
        'topic' => 'evidence.request.delete',
        'evidence_request_id' => $prePlane->id,
        'idempotency_key' => 'job2:' . $prePlane->id,
        'payload' => ['request_id' => $prePlane->id, 'actor' => EvidenceActor::system('test'), 'reason_code' => 'customer_deletion'],
    ]);
    $plane->shouldReceive('requestDeletion')->once()->andThrow(new PlaneException(PlaneException::ERROR_NOT_FOUND, 'not found', 404));
    (new RequestPlaneDeletion($prePlane->id, EvidenceActor::system('test'), 'customer_deletion', $outbox2->id))->handle($plane, app(EvidenceDeletion::class));
    expect($outbox2->refresh()->processed_at)->not->toBeNull();
});

it('I-19 keeps protected signed submissions exempt from automatic retention', function () {
    [, , $form] = H2cFixtures::userWorkspaceForm($this);
    $form->forceFill(['submission_retention_value' => 1, 'submission_retention_unit' => 'day'])->save();
    $signed = H2cFixtures::submission($form, ['signature_evidence' => ['identity' => ['method' => 'email_otp']]]);
    $signed->forceFill(['updated_at' => now()->subDays(3), 'is_signed' => true])->save();

    expect(app(\App\Service\Forms\SubmissionRetentionService::class)->countExpired($form))->toBe(0)
        ->and(app(\App\Service\Forms\SubmissionRetentionService::class)->countExempt($form))->toBe(1)
        ->and(app(\App\Service\Forms\SubmissionRetentionService::class)->purge($form))->toBe(0)
        ->and($signed->fresh())->not->toBeNull();
});
