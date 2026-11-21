<?php

declare(strict_types=1);

use App\Services\Evidence\Core\Base64Url;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Core\Merkle;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Evidence\Plane\PlaneException;
use App\Services\Evidence\Support\EvidenceActor;
use App\Services\Evidence\Trust\PinnedTrust;
use Illuminate\Support\Str;

beforeEach(function () {
    config(['evidence.enabled' => true, 'evidence.environment' => 'test', 'evidence.fake_plane.state_path' => null]);
});

function h2aTime(): string
{
    return '2026-09-23T08:00:00.000Z';
}

function h2aBuildObjects(string $requestId, int $epoch, string $leaseId): array
{
    $definition = ['title' => 'Agreement', 'properties' => [], 'language' => 'he', 'layout_rtl' => true];
    $f = ['type' => 'formy.evidence.form-definition/v1', 'form_id' => '42', 'definition_digest' => Digest::of(CanonicalJson::encode($definition)), 'definition' => $definition];
    $fBytes = CanonicalJson::encode($f);
    $p = [
        'type' => 'formy.evidence.approval-input/v1', 'environment' => 'test', 'profile' => 'formy.s1.ordinary/v1', 'request_id' => $requestId, 'workspace_id' => '7',
        'form' => ['id' => '42', 'title' => 'Agreement', 'language' => 'he', 'direction' => 'rtl', 'definition_digest' => $f['definition_digest'], 'definition_object' => Digest::of($fBytes)],
        'purpose' => ['code' => 'business_agreement', 'allowlist_version' => 'allowlist/v1'],
        'signer_capacity' => ['code' => 'self', 'declared' => true, 'statement' => null],
        'binding' => ['id' => (string) Str::uuid7(), 'issued_at' => h2aTime(), 'origin' => 'https://example.test'],
        'content' => [['kind' => 'block', 'id' => 'b1', 'block_type' => 'nf-text', 'text' => 'Please sign']],
        'disclosure' => ['version' => 'he-v1', 'text' => 'Disclosure', 'locale' => 'he'],
    ];
    $pBytes = CanonicalJson::encode($p);
    $a = [
        'type' => 'formy.evidence.consent-event/v1', 'environment' => 'test', 'request_id' => $requestId, 'event_id' => (string) Str::uuid7(), 'action' => 'approve', 'approval_input' => Digest::of($pBytes),
        'participant' => ['ref' => 'p1', 'role' => 'signer'], 'verification' => ['channel' => 'email_otp', 'email_masked' => 'o***@example.test', 'verified_at' => h2aTime()],
        'consent' => ['disclosure_version' => 'he-v1', 'accepted' => true, 'client_reported_at' => h2aTime()], 'capacity_acknowledged' => true,
        'platform_recorded_at' => h2aTime(), 'capture' => ['lease_id' => $leaseId, 'epoch' => $epoch], 'context' => ['ip_address' => '203.0.113.5', 'user_agent' => 'UA'],
    ];
    $aBytes = CanonicalJson::encode($a);
    $dBytes = '%PDF fake';
    $objects = [
        ['role' => 'approval-input', 'media_type' => 'application/json', 'bytes' => strlen($pBytes), 'digest' => Digest::of($pBytes), 'bytes_raw' => $pBytes],
        ['role' => 'consent-event', 'media_type' => 'application/json', 'bytes' => strlen($aBytes), 'digest' => Digest::of($aBytes), 'bytes_raw' => $aBytes],
        ['role' => 'form-definition', 'media_type' => 'application/json', 'bytes' => strlen($fBytes), 'digest' => Digest::of($fBytes), 'bytes_raw' => $fBytes],
        ['role' => 'rendition', 'media_type' => 'application/pdf', 'bytes' => strlen($dBytes), 'digest' => Digest::of($dBytes), 'bytes_raw' => $dBytes],
    ];
    usort($objects, fn ($a, $b) => [$a['role'], $a['digest']] <=> [$b['role'], $b['digest']]);
    $manifestObjects = array_map(fn ($o) => array_diff_key($o, ['bytes_raw' => true]), $objects);
    $manifest = ['type' => 'formy.evidence.manifest/v1', 'environment' => 'test', 'profile' => 'formy.s1.ordinary/v1', 'request_id' => $requestId, 'manifest_id' => (string) Str::uuid7(), 'workspace_id' => '7', 'approval_input' => Digest::of($pBytes), 'consent_events' => [Digest::of($aBytes)], 'allowlist_version' => 'allowlist/v1', 'objects' => $manifestObjects, 'created_at' => h2aTime()];

    return [$objects, $manifest, $pBytes, $aBytes];
}

function h2aPrepare(FakeEvidencePlane $plane): array
{
    $lease = $plane->lease();
    $requestId = (string) Str::uuid7();
    [$objects, $manifest] = h2aBuildObjects($requestId, $lease->epoch, $lease->id);
    $uploads = $plane->intake($requestId, '7', array_map(fn ($o) => ['digest' => $o['digest'], 'bytes' => $o['bytes'], 'media_type' => $o['media_type']], $objects))['uploads'];
    foreach ($uploads as $i => $upload) {
        $plane->upload($upload, $objects[$i]['bytes_raw']);
    }
    $manifestBytes = CanonicalJson::encode($manifest);
    $manifestResponse = $plane->submitManifest($requestId, $lease->epoch, $manifestBytes);
    $receipts = array_map(fn ($encoded) => Digest::of(Base64Url::decode($encoded)), $manifestResponse['receipts']);
    sort($receipts);
    $completionId = (string) Str::uuid7();
    $completion = ['type' => 'formy.evidence.completion/v1', 'environment' => 'test', 'profile' => 'formy.s1.ordinary/v1', 'completion_id' => $completionId, 'request_id' => $requestId, 'workspace_id' => '7', 'outcome' => 'completed', 'manifest' => Digest::of($manifestBytes), 'manifest_attestation' => Digest::of($manifestResponse['attestation']), 'approval_input' => $manifest['approval_input'], 'consent_events' => $manifest['consent_events'], 'receipts' => $receipts, 'participants' => [['ref' => 'p1', 'role' => 'signer', 'action' => 'approve', 'verification' => 'email_otp']], 'time_evidence' => null, 'reserved_at' => h2aTime()];

    return [$lease, $requestId, $completionId, $manifestResponse, CanonicalJson::encode($completion)];
}

it('runs the fake plane full lifecycle and verifies signed artifacts and proof', function () {
    $this->travelTo('2026-09-23 08:00:00');
    $plane = new FakeEvidencePlane();
    [$lease, $requestId, $completionId, $manifestResponse, $completionBytes] = h2aPrepare($plane);
    $trust = new PinnedTrust($plane);

    $manifestJws = $trust->verify($manifestResponse['attestation'], 'formy-evidence-manifest+jws');
    expect(Digest::of($manifestJws->payloadBytes))->toBe($manifestResponse['manifest_digest']);

    $completionResponse = $plane->publishCompletion($requestId, $completionId, $lease->epoch, $completionBytes);
    $completionJws = $trust->verify($completionResponse['completion'], 'formy-evidence-completion+jws');
    expect($completionJws->header)->toHaveKeys(['formy_decision_id', 'formy_epoch', 'formy_decided_at']);

    $certificate = 'certificate bytes';
    $upload = $plane->intake($requestId, '7', [['digest' => Digest::of($certificate), 'bytes' => strlen($certificate), 'media_type' => 'application/pdf']])['uploads'][0];
    $plane->upload($upload, $certificate);
    $delivery = ['type' => 'formy.evidence.delivery/v1', 'environment' => 'test', 'completion_id' => $completionId, 'completion' => $completionResponse['completion_digest'], 'objects' => [['role' => 'completion-certificate', 'media_type' => 'application/pdf', 'bytes' => strlen($certificate), 'digest' => Digest::of($certificate)]], 'created_at' => h2aTime()];
    $deliveryResponse = $plane->submitDelivery($completionId, $lease->epoch, CanonicalJson::encode($delivery));
    $trust->verify($deliveryResponse['attestation'], 'formy-evidence-delivery+jws');

    $this->travelTo('2026-09-24 08:00:00');
    $root = $plane->root('2026-09-23');
    $verifiedRoot = $trust->verify($root['root'], 'formy-evidence-root+jws');
    $proof = $plane->proof($completionId);
    $leafBytes = CanonicalJson::encode($proof['proof']['leaf']);
    $path = array_map('hex2bin', $proof['proof']['audit_path']);
    expect(Merkle::verifyInclusion($leafBytes, $proof['proof']['leaf_index'], $proof['proof']['tree_size'], $path, hex2bin(substr($verifiedRoot->payload->get('root'), 8))))->toBeTrue();
});

it('I-6 refuses a manifest when an object is missing or mismatched', function () {
    $plane = new FakeEvidencePlane();
    $lease = $plane->lease();
    $requestId = (string) Str::uuid7();
    [$objects, $manifest] = h2aBuildObjects($requestId, $lease->epoch, $lease->id);
    $plane->intake($requestId, '7', array_map(fn ($o) => ['digest' => $o['digest'], 'bytes' => $o['bytes'], 'media_type' => $o['media_type']], $objects));

    expect(fn () => $plane->submitManifest($requestId, $lease->epoch, CanonicalJson::encode($manifest)))
        ->toThrow(PlaneException::class);
});

it('I-7 I-8 I-9 enforce publication idempotency pause and stale epochs', function () {
    $plane = new FakeEvidencePlane();
    [$lease, $requestId, $completionId,, $completionBytes] = h2aPrepare($plane);
    $first = $plane->publishCompletion($requestId, $completionId, $lease->epoch, $completionBytes);
    expect($plane->publishCompletion($requestId, $completionId, $lease->epoch, $completionBytes)['completion'])->toBe($first['completion']);

    $changed = str_replace('completed', 'completeD', $completionBytes);
    expect(fn () => $plane->publishCompletion($requestId, $completionId, $lease->epoch, $changed))->toThrow(PlaneException::class);

    $plane2 = new FakeEvidencePlane();
    [$lease2, $request2, $completion2,, $bytes2] = h2aPrepare($plane2);
    $pause1 = $plane2->pause(EvidenceActor::system('test'), 'drill', null);
    $pause2 = $plane2->pause(EvidenceActor::system('test'), 'drill', null);
    expect($pause2['epoch'])->toBe($pause1['epoch'] + 1)
        ->and(fn () => $plane2->publishCompletion($request2, $completion2, $lease2->epoch, $bytes2))->toThrow(PlaneException::class);
    $plane2->resume(EvidenceActor::system('test'), 'change-1', 'ok', []);
    expect(fn () => $plane2->publishCompletion($request2, $completion2, $lease2->epoch, $bytes2))->toThrow(PlaneException::class);

    $plane3 = new FakeEvidencePlane();
    [$lease3, $request3, $completion3,, $bytes3] = h2aPrepare($plane3);
    $plane3->loseNextResponse('publishCompletion');
    expect(fn () => $plane3->publishCompletion($request3, $completion3, $lease3->epoch, $bytes3))->toThrow(PlaneException::class);
    expect($plane3->lookupCompletion($completion3)['state'])->toBe('published');
});

it('I-12 builds an empty day root and I-19 deletes request endpoints and lists holds', function () {
    $this->travelTo('2026-09-24 08:00:00');
    $plane = new FakeEvidencePlane();
    $root = $plane->root('2026-09-23');
    expect($root)->toHaveKey('root');

    [$lease, $requestId, $completionId,, $completionBytes] = h2aPrepare($plane);
    $plane->publishCompletion($requestId, $completionId, $lease->epoch, $completionBytes);
    $hold = $plane->placeHold((string) Str::uuid7(), ['type' => 'request', 'ref' => $requestId], 'litigation', EvidenceActor::system('test'));
    expect($plane->holds()[0]['hold_id'])->toBe($hold['hold_id']);
    // G09 F1: like the real plane, a held request refuses deletion until the hold is released.
    expect(fn () => $plane->requestDeletion($requestId, EvidenceActor::system('test'), 'customer_deletion'))
        ->toThrow(fn (PlaneException $e) => expect([$e->errorCode, $e->httpStatus, $e->retryable])->toBe([PlaneException::ERROR_CONFLICT, 409, true]));
    expect($plane->lookupCompletion($completionId)['state'])->toBe('published');
    $plane->releaseHold($hold['hold_id'], EvidenceActor::system('test'), (string) Str::uuid());
    $plane->requestDeletion($requestId, EvidenceActor::system('test'), 'customer_deletion');
    expect(fn () => $plane->objectUrl($requestId, str_repeat('0', 64)))->toThrow(PlaneException::class)
        ->and(fn () => $plane->lookupCompletion($completionId))->toThrow(PlaneException::class);
});

it('I-15 refuses the fake plane in production configuration', function () {
    config(['evidence.environment' => 'production']);
    expect(fn () => new FakeEvidencePlane())->toThrow(RuntimeException::class);
});

it('persists file state across fake plane instances', function () {
    $dir = storage_path('framework/testing/evidence-fake-h2a');
    if (! is_dir($dir)) {
        mkdir($dir, 0775, true);
    }
    config(['evidence.fake_plane.state_path' => $dir]);
    $plane = new FakeEvidencePlane();
    $plane->reset();
    $lease = $plane->lease();
    $again = new FakeEvidencePlane();
    expect($again->status()['epoch'])->toBe($lease->epoch);
});

it('matches pause and stale epoch semantics across capture methods', function () {
    $plane = new FakeEvidencePlane();
    [$lease, $requestId, $completionId,, $completionBytes] = h2aPrepare($plane);
    $actor = EvidenceActor::system('test');
    $pause = $plane->pause($actor, 'drill', null);
    expect($pause['epoch'])->toBe($lease->epoch + 1)
        ->and(fn () => $plane->lease())->toThrow(PlaneException::class)
        ->and(fn () => $plane->intake($requestId, '7', []))->toThrow(PlaneException::class)
        ->and(fn () => $plane->publishCompletion($requestId, $completionId, $pause['epoch'], $completionBytes))->toThrow(PlaneException::class);
    $resume = $plane->resume($actor, 'change', 'done', []);
    expect($resume['state'])->toBe('running')
        ->and($resume['epoch'])->toBe($pause['epoch'] + 1)
        ->and($plane->resume($actor, 'change', 'done', [])['epoch'])->toBe($resume['epoch']);

    expect(fn () => $plane->publishCompletion($requestId, $completionId, $lease->epoch, $completionBytes))->toThrow(PlaneException::class);
});

it('returns object_mismatch for wrong upload bytes and not_ready before all uploads', function () {
    $plane = new FakeEvidencePlane();
    $lease = $plane->lease();
    $requestId = (string) Str::uuid7();
    [$objects, $manifest] = h2aBuildObjects($requestId, $lease->epoch, $lease->id);
    $uploads = $plane->intake($requestId, '7', array_map(fn ($o) => ['digest' => $o['digest'], 'bytes' => $o['bytes'], 'media_type' => $o['media_type']], $objects))['uploads'];

    try {
        $plane->upload($uploads[0], 'wrong bytes');
        expect(false)->toBeTrue('Expected object mismatch');
    } catch (PlaneException $e) {
        expect($e->errorCode)->toBe(PlaneException::ERROR_OBJECT_MISMATCH);
    }

    foreach (array_slice($uploads, 1) as $i => $upload) {
        $plane->upload($upload, $objects[$i + 1]['bytes_raw']);
    }
    try {
        $plane->submitManifest($requestId, $lease->epoch, CanonicalJson::encode($manifest));
        expect(false)->toBeTrue('Expected not ready');
    } catch (PlaneException $e) {
        expect($e->errorCode)->toBe(PlaneException::ERROR_NOT_READY);
    }
});

it('returns conflict for a different completion payload and not_ready for delivery before completion', function () {
    $plane = new FakeEvidencePlane();
    [$lease, $requestId, $completionId,, $completionBytes] = h2aPrepare($plane);
    $first = $plane->publishCompletion($requestId, $completionId, $lease->epoch, $completionBytes);
    $changed = str_replace('"reserved_at":"2026-09-23T08:00:00.000Z"', '"reserved_at":"2026-09-23T08:00:00.001Z"', $completionBytes);
    try {
        $plane->publishCompletion($requestId, $completionId, $lease->epoch, $changed);
        expect(false)->toBeTrue('Expected conflict');
    } catch (PlaneException $e) {
        expect($e->errorCode)->toBe(PlaneException::ERROR_CONFLICT);
    }
    expect($plane->publishCompletion($requestId, $completionId, $lease->epoch, $completionBytes)['completion'])->toBe($first['completion']);

    $otherCompletion = (string) Str::uuid7();
    $delivery = ['type' => 'formy.evidence.delivery/v1', 'environment' => 'test', 'completion_id' => $otherCompletion, 'completion' => Digest::of('missing'), 'objects' => [['role' => 'completion-certificate', 'media_type' => 'application/pdf', 'bytes' => 1, 'digest' => Digest::of('x')]], 'created_at' => h2aTime()];
    try {
        $plane->submitDelivery($otherCompletion, $lease->epoch, CanonicalJson::encode($delivery));
        expect(false)->toBeTrue('Expected not_ready');
    } catch (PlaneException $e) {
        expect($e->errorCode)->toBe(PlaneException::ERROR_NOT_READY);
    }
});

it('returns not_found for deleting unknown requests, preserves deletion idempotency, and serves fake archives', function () {
    $plane = new FakeEvidencePlane();
    expect(fn () => $plane->requestDeletion((string) Str::uuid7(), EvidenceActor::system('test'), 'customer_deletion'))->toThrow(PlaneException::class);

    [$lease, $requestId, $completionId,, $completionBytes] = h2aPrepare($plane);
    $completion = $plane->publishCompletion($requestId, $completionId, $lease->epoch, $completionBytes);
    $payload = CanonicalJson::decodeCanonical($completionBytes)->toArray();
    $digestHex = Digest::hexOf($payload['approval_input']);
    $url = $plane->objectUrl($requestId, $digestHex);
    expect($url['url'])->toStartWith('fake-plane://archive/')
        ->and(Digest::of($plane->fakeReadArchive($requestId, $digestHex)))->toBe($payload['approval_input']);

    $first = $plane->requestDeletion($requestId, EvidenceActor::system('test'), 'customer_deletion');
    $second = $plane->requestDeletion($requestId, EvidenceActor::system('test'), 'customer_deletion');
    expect($second)->toBe($first)
        ->and(fn () => $plane->lookupCompletion($completionId))->toThrow(PlaneException::class)
        ->and(fn () => $plane->proof($completionId))->toThrow(PlaneException::class)
        ->and($completion['completion_digest'])->toStartWith('sha-256:');
});

it('places releases and lists holds and validates the legacy root chain', function () {
    $plane = new FakeEvidencePlane();
    $actor = EvidenceActor::system('test');
    $holdId = (string) Str::uuid7();
    [$lease, $requestId] = h2aPrepare($plane);
    $placed = $plane->placeHold($holdId, ['type' => 'request', 'ref' => $requestId], 'litigation', $actor);
    $released = $plane->releaseHold($holdId, $actor, 'change-1');
    expect($placed['hold_id'])->toBe($holdId)
        ->and($released['released_at'])->not->toBeNull()
        ->and($plane->holds()[0]['hold_id'])->toBe($holdId);

    $root1 = ['type' => 'formy.evidence.legacy-root/v1', 'environment' => 'test', 'snapshot_id' => (string) Str::uuid7(), 'watermark' => '1', 'previous_watermark' => '0', 'taken_at' => h2aTime(), 'tree_size' => 0, 'root' => Digest::fromHex(bin2hex(hash('sha256', '', true))), 'counts' => ['valid' => 0, 'invalid' => 0, 'unsealed' => 0], 'previous' => null];
    $signed1 = $plane->signLegacyRoot($root1['snapshot_id'], $lease->epoch, CanonicalJson::encode($root1));
    $root2 = $root1;
    $root2['snapshot_id'] = (string) Str::uuid7();
    $root2['watermark'] = '2';
    $root2['previous_watermark'] = '1';
    $root2['previous'] = $signed1['digest'];
    $signed2 = $plane->signLegacyRoot($root2['snapshot_id'], $lease->epoch, CanonicalJson::encode($root2));
    expect($signed2['digest'])->toStartWith('sha-256:');

    $bad = $root2;
    $bad['snapshot_id'] = (string) Str::uuid7();
    $bad['previous'] = null;
    expect(fn () => $plane->signLegacyRoot($bad['snapshot_id'], $lease->epoch, CanonicalJson::encode($bad)))->toThrow(PlaneException::class);
});
