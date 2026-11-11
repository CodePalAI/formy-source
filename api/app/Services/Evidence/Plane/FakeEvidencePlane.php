<?php

declare(strict_types=1);

namespace App\Services\Evidence\Plane;

use App\Services\Evidence\Core\Base64Url;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Core\EvidenceCoreException;
use App\Services\Evidence\Core\EvidenceSchema;
use App\Services\Evidence\Core\EvidenceTime;
use App\Services\Evidence\Core\Jws;
use App\Services\Evidence\Core\Merkle;
use App\Services\Evidence\Core\P384;
use App\Services\Evidence\Core\SoftwareJwsSigner;
use App\Services\Evidence\Core\TrustBundle;
use App\Services\Evidence\Support\EvidenceActor;
use Carbon\CarbonImmutable;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

final class FakeEvidencePlane implements EvidencePlane
{
    private array $memory;
    private array $failures = [];
    private array $lostResponses = [];

    public static function isRefused(): bool
    {
        return app()->environment('production') || config('evidence.environment') === 'production';
    }

    public function __construct()
    {
        if (self::isRefused()) {
            throw new RuntimeException('Fake evidence plane is refused in production.');
        }
        $this->memory = $this->freshState();
        $this->loadState();
    }

    public function reset(): void
    {
        $this->memory = $this->freshState();
        if ($this->statePath() !== null) {
            $this->persist($this->memory);
        }
    }

    public function forcePause(): void
    {
        $this->withState(function (array &$state): void {
            $state['control']['state'] = 'paused';
            $state['control']['epoch']++;
            $state['control']['changed_at'] = $this->now();
            $state['control']['reason_code'] = 'drill';
        });
    }

    public function failNext(string $method, PlaneException $e): void
    {
        $this->failures[$method][] = $e;
    }

    public function loseNextResponse(string $method): void
    {
        $this->lostResponses[$method] = ($this->lostResponses[$method] ?? 0) + 1;
    }

    public function lease(): PlaneLease
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state): array {
            $this->assertRunning($state);
            $issuedAt = CarbonImmutable::now('UTC');
            $expiresAt = $issuedAt->addSeconds(60);
            $lease = [
                'lease_id' => (string) Str::uuid7(),
                'epoch' => $state['control']['epoch'],
                'state' => 'running',
                'issued_at' => EvidenceTime::format($issuedAt->toDateTimeImmutable()),
                'expires_at' => EvidenceTime::format($expiresAt->toDateTimeImmutable()),
            ];
            $state['leases'][$lease['lease_id']] = $lease;

            return $lease;
        });
        $this->after(__FUNCTION__);

        return PlaneLease::fromArray($result);
    }

    public function status(): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(fn (array &$state): array => [
            'environment' => config('evidence.environment'),
            'state' => $state['control']['state'],
            'epoch' => $state['control']['epoch'],
            'changed_at' => $state['control']['changed_at'],
            'reason_code' => $state['control']['reason_code'],
            'keys' => array_map(fn (array $key): array => ['kid' => $key['kid'], 'purposes' => [$key['purpose']], 'status' => 'active'], array_values($state['keys'])),
            'inventory' => ['last_root_date' => $state['root_head']['date'], 'last_root_digest' => $state['root_head']['digest']],
            'checks' => ['table' => true, 'archive' => true, 'keys' => true],
            'time' => $this->now(),
        ]);
        $this->after(__FUNCTION__);

        return $result;
    }

    public function intake(string $requestId, string $workspaceId, array $objects): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($requestId, $workspaceId, $objects): array {
            $this->assertNotDeleted($state, $requestId);
            $this->assertRunning($state);
            if (count($objects) > (int) config('evidence.limits.objects', 40)) {
                throw new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Too many objects.', 400, false);
            }
            $uploads = [];
            foreach ($objects as $object) {
                $digest = (string) ($object['digest'] ?? '');
                $bytes = (int) ($object['bytes'] ?? -1);
                $mediaType = (string) ($object['media_type'] ?? 'application/octet-stream');
                if (! Digest::isDigest($digest) || $bytes < 0) {
                    throw new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Invalid intake object.', 400, false);
                }
                $hex = Digest::hexOf($digest);
                $state['requests'][$requestId] ??= ['workspace_id' => $workspaceId, 'objects' => [], 'manifests' => [], 'deleted' => null, 'delete_after' => null];
                $state['workspace_requests'][$workspaceId][$requestId] = true;
                $existing = $state['requests'][$requestId]['objects'][$hex] ?? null;
                if (($existing['state'] ?? null) === 'archived') {
                    $uploads[] = ['digest' => $digest, 'state' => 'adopted'];
                    continue;
                }
                $state['requests'][$requestId]['objects'][$hex] = ['digest' => $digest, 'bytes' => $bytes, 'media_type' => $mediaType, 'state' => 'intake'];
                $uploads[] = [
                    'digest' => $digest,
                    'method' => 'PUT',
                    'url' => "fake-plane://intake/{$requestId}/{$hex}",
                    'headers' => ['x-amz-checksum-sha256' => base64_encode(hex2bin($hex)), 'content-type' => $mediaType],
                    'expires_at' => EvidenceTime::format(CarbonImmutable::now('UTC')->addMinutes(5)->toDateTimeImmutable()),
                ];
            }

            return ['uploads' => $uploads];
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function upload(array $upload, string $bytes): void
    {
        $this->before(__FUNCTION__);
        $this->withState(function (array &$state) use ($upload, $bytes): void {
            $url = (string) ($upload['url'] ?? '');
            if (preg_match('#^fake-plane://intake/([^/]+)/([0-9a-f]{64})$#', $url, $matches) !== 1) {
                throw new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Invalid fake upload URL.', 400, false);
            }
            [, $requestId, $hex] = $matches;
            $digest = Digest::fromHex($hex);
            $declared = $state['requests'][$requestId]['objects'][$hex] ?? null;
            if (! is_array($declared)) {
                throw new PlaneException(PlaneException::ERROR_NOT_FOUND, 'Unknown intake object.', 404, false);
            }
            $checksum = (string) (($upload['headers'] ?? [])['x-amz-checksum-sha256'] ?? '');
            if ($checksum !== base64_encode(hash('sha256', $bytes, true)) || Digest::of($bytes) !== $digest || strlen($bytes) !== (int) $declared['bytes']) {
                throw new PlaneException(PlaneException::ERROR_OBJECT_MISMATCH, 'Object bytes do not match intake declaration.', 409, false);
            }
            $state['requests'][$requestId]['objects'][$hex]['state'] = 'uploaded';
            $this->putBytes($state, $requestId, $hex, $bytes);
        });
        $this->after(__FUNCTION__);
    }

    public function submitManifest(string $requestId, int $epoch, string $manifestBytes): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($requestId, $epoch, $manifestBytes): array {
            $this->assertNotDeleted($state, $requestId);
            $this->assertRunningEpoch($state, $epoch);
            $manifest = $this->decodeEvidence($manifestBytes, 'formy.evidence.manifest/v1');
            if (($manifest['request_id'] ?? null) !== $requestId) {
                throw new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Manifest request mismatch.', 400, false);
            }
            $manifestDigest = Digest::of($manifestBytes);
            if (isset($state['requests'][$requestId]['manifests'][Digest::hexOf($manifestDigest)])) {
                return $state['requests'][$requestId]['manifests'][Digest::hexOf($manifestDigest)]['response'];
            }

            $receipts = [];
            foreach ($manifest['objects'] as $object) {
                $hex = Digest::hexOf($object['digest']);
                $stored = $state['requests'][$requestId]['objects'][$hex] ?? null;
                if (! is_array($stored) || ($stored['state'] ?? null) !== 'uploaded') {
                    throw new PlaneException(PlaneException::ERROR_NOT_READY, 'Manifest object is missing.', 422, true);
                }
                if ((int) $stored['bytes'] !== (int) $object['bytes'] || ($stored['digest'] ?? null) !== $object['digest']) {
                    throw new PlaneException(PlaneException::ERROR_OBJECT_MISMATCH, 'Manifest object declaration mismatches intake.', 409, false);
                }
                $storedBytes = $this->getBytes($state, $requestId, $hex);
                if (Digest::of($storedBytes) !== $object['digest'] || strlen($storedBytes) !== (int) $object['bytes']) {
                    throw new PlaneException(PlaneException::ERROR_OBJECT_MISMATCH, 'Archived object does not match digest or size.', 409, false);
                }
                $receipt = [
                    'type' => 'formy.evidence.archive-receipt/v1',
                    'environment' => config('evidence.environment'),
                    'request_id' => $requestId,
                    'digest' => $object['digest'],
                    'bytes' => (int) $object['bytes'],
                    'media_type' => (string) $object['media_type'],
                    'archive' => [
                        'region' => config('evidence.plane_region', 'il-central-1'),
                        'key' => "objects/{$requestId}/{$hex}",
                        'version_id' => 'fake-' . $hex,
                        'lock_mode' => 'COMPLIANCE',
                        'retain_until' => EvidenceTime::format(CarbonImmutable::now('UTC')->addDays((int) config('evidence.retention.lock_days', 30))->toDateTimeImmutable()),
                    ],
                    'stored_at' => $this->now(),
                ];
                EvidenceSchema::validate($receipt);
                $receiptBytes = CanonicalJson::encode($receipt);
                $receipts[] = Base64Url::encode($receiptBytes);
                $state['requests'][$requestId]['objects'][$hex]['state'] = 'archived';
                $state['requests'][$requestId]['objects'][$hex]['receipt'] = $receipt;
                $state['requests'][$requestId]['objects'][$hex]['receipt_digest'] = Digest::of($receiptBytes);
            }
            $attestation = $this->sign($state, 'manifest', 'formy-evidence-manifest+jws', $manifestBytes);
            $response = ['manifest_digest' => $manifestDigest, 'attestation' => $attestation, 'receipts' => $receipts];
            $state['requests'][$requestId]['manifests'][Digest::hexOf($manifestDigest)] = [
                'manifest' => $manifest,
                'bytes' => $manifestBytes,
                'attestation' => $attestation,
                'attestation_digest' => Digest::of($attestation),
                'response' => $response,
            ];

            return $response;
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function publishCompletion(string $requestId, string $completionId, int $epoch, string $payloadBytes): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($requestId, $completionId, $epoch, $payloadBytes): array {
            $this->assertNotDeleted($state, $requestId);
            $completion = $this->decodeEvidence($payloadBytes, 'formy.evidence.completion/v1');
            if (($completion['request_id'] ?? null) !== $requestId || ($completion['completion_id'] ?? null) !== $completionId) {
                throw new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Completion request mismatch.', 400, false);
            }
            $payloadDigest = Digest::of($payloadBytes);
            if (isset($state['completions'][$completionId])) {
                $decision = $state['completions'][$completionId];
                if (($decision['payload_digest'] ?? null) !== $payloadDigest) {
                    throw new PlaneException(PlaneException::ERROR_CONFLICT, 'Completion id already has a different payload.', 409, false);
                }
                return $decision['response'];
            }
            $this->assertRunningEpoch($state, $epoch);
            $manifestHex = Digest::hexOf($completion['manifest']);
            $manifest = $state['requests'][$requestId]['manifests'][$manifestHex] ?? null;
            if (! is_array($manifest)) {
                throw new PlaneException(PlaneException::ERROR_NOT_READY, 'Manifest is not attested.', 422, true);
            }
            if ($completion['manifest_attestation'] !== $manifest['attestation_digest']) {
                throw new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Completion manifest attestation mismatch.', 400, false);
            }
            $manifestPayload = $manifest['manifest'];
            if ($completion['approval_input'] !== $manifestPayload['approval_input'] || $completion['consent_events'] !== $manifestPayload['consent_events']) {
                throw new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Completion manifest references mismatch.', 400, false);
            }
            $receiptDigests = [];
            foreach ($manifestPayload['objects'] as $object) {
                $receiptDigests[] = $state['requests'][$requestId]['objects'][Digest::hexOf($object['digest'])]['receipt_digest'];
            }
            sort($receiptDigests);
            $given = $completion['receipts'];
            sort($given);
            if ($given !== $receiptDigests) {
                throw new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Completion receipts mismatch.', 400, false);
            }
            $decisionId = (string) Str::uuid7();
            $decidedAt = $this->now();
            $completionJws = $this->sign($state, 'completion', 'formy-evidence-completion+jws', $payloadBytes, [
                'formy_decision_id' => $decisionId,
                'formy_epoch' => $state['control']['epoch'],
                'formy_decided_at' => $decidedAt,
            ]);
            $completionDigest = Digest::of($completionJws);
            $date = CarbonImmutable::now('UTC')->format('Y-m-d');
            $leaf = ['type' => 'formy.evidence.inventory-leaf/v1', 'completion_id' => $completionId, 'completion' => $completionDigest, 'nonce' => bin2hex(random_bytes(32))];
            EvidenceSchema::validate($leaf);
            $state['inventory'][$date][$completionId] = $leaf;
            $state['proof_index'][$completionId] = ['date' => $date, 'leaf' => $leaf, 'request_id' => $requestId];
            $response = ['decision_id' => $decisionId, 'epoch' => $state['control']['epoch'], 'decided_at' => $decidedAt, 'completion' => $completionJws, 'completion_digest' => $completionDigest, 'inventory_date' => $date];
            $state['completions'][$completionId] = ['request_id' => $requestId, 'payload_digest' => $payloadDigest, 'state' => 'published', 'response' => $response];
            $state['requests'][$requestId]['completion_ids'][] = $completionId;

            return $response;
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function lookupCompletion(string $completionId): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($completionId): array {
            $decision = $state['completions'][$completionId] ?? null;
            if (! is_array($decision)) {
                return ['state' => 'none'];
            }
            $this->assertNotDeleted($state, (string) $decision['request_id']);

            return ['state' => 'published', ...$decision['response']];
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function submitDelivery(string $completionId, int $epoch, string $deliveryBytes): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($completionId, $epoch, $deliveryBytes): array {
            $this->assertRunningEpoch($state, $epoch);
            $delivery = $this->decodeEvidence($deliveryBytes, 'formy.evidence.delivery/v1');
            if (($delivery['completion_id'] ?? null) !== $completionId) {
                throw new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Delivery completion mismatch.', 400, false);
            }
            $decision = $state['completions'][$completionId] ?? null;
            if (! is_array($decision)) {
                throw new PlaneException(PlaneException::ERROR_NOT_READY, 'Completion is not published.', 422, true);
            }
            $requestId = (string) $decision['request_id'];
            $this->assertNotDeleted($state, $requestId);
            if ($delivery['completion'] !== $decision['response']['completion_digest']) {
                throw new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Delivery completion digest mismatch.', 400, false);
            }
            $deliveryDigest = Digest::of($deliveryBytes);
            if (isset($state['deliveries'][$completionId][$deliveryDigest])) {
                return $state['deliveries'][$completionId][$deliveryDigest];
            }
            $receipts = [];
            foreach ($delivery['objects'] as $object) {
                $hex = Digest::hexOf($object['digest']);
                $stored = $state['requests'][$requestId]['objects'][$hex] ?? null;
                if (! is_array($stored) || ! in_array($stored['state'] ?? null, ['uploaded', 'archived'], true)) {
                    throw new PlaneException(PlaneException::ERROR_NOT_READY, 'Delivery object missing.', 422, true);
                }
                $bytes = $this->getBytes($state, $requestId, $hex);
                if (Digest::of($bytes) !== $object['digest'] || strlen($bytes) !== (int) $object['bytes']) {
                    throw new PlaneException(PlaneException::ERROR_OBJECT_MISMATCH, 'Delivery object mismatch.', 409, false);
                }
                $receipt = [
                    'type' => 'formy.evidence.archive-receipt/v1', 'environment' => config('evidence.environment'), 'request_id' => $requestId,
                    'digest' => $object['digest'], 'bytes' => (int) $object['bytes'], 'media_type' => (string) $object['media_type'],
                    'archive' => ['region' => config('evidence.plane_region', 'il-central-1'), 'key' => "objects/{$requestId}/{$hex}", 'version_id' => 'fake-' . $hex, 'lock_mode' => 'COMPLIANCE', 'retain_until' => EvidenceTime::format(CarbonImmutable::now('UTC')->addDays((int) config('evidence.retention.lock_days', 30))->toDateTimeImmutable())],
                    'stored_at' => $this->now(),
                ];
                $receipts[] = Base64Url::encode(CanonicalJson::encode($receipt));
            }
            $attestation = $this->sign($state, 'completion', 'formy-evidence-delivery+jws', $deliveryBytes);
            $response = ['attestation' => $attestation, 'receipts' => $receipts];
            $state['deliveries'][$completionId][$deliveryDigest] = $response;

            return $response;
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function objectUrl(string $requestId, string $digestHex): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($requestId, $digestHex): array {
            $this->assertNotDeleted($state, $requestId);
            if (! isset($state['requests'][$requestId]['objects'][$digestHex])) {
                throw new PlaneException(PlaneException::ERROR_NOT_FOUND, 'Object not found.', 404, false);
            }

            return ['url' => "fake-plane://archive/{$requestId}/{$digestHex}", 'expires_at' => EvidenceTime::format(CarbonImmutable::now('UTC')->addMinutes(5)->toDateTimeImmutable())];
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function root(string $date): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($date): array {
            $this->ensurePastDate($date);
            $this->ensureRoot($state, $date);

            return ['root' => $state['roots'][$date]['root_jws']];
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function proof(string $completionId): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($completionId): array {
            $idx = $state['proof_index'][$completionId] ?? null;
            if (! is_array($idx)) {
                throw new PlaneException(PlaneException::ERROR_NOT_FOUND, 'Completion not found.', 404, false);
            }
            $this->assertNotDeleted($state, (string) $idx['request_id']);
            $date = (string) $idx['date'];
            $this->ensurePastDate($date);
            $this->ensureRoot($state, $date);
            $leaves = $this->leavesForDate($state, $date);
            $ids = array_keys($leaves);
            $index = array_search($completionId, $ids, true);
            $leafBytes = array_map(fn (array $leaf): string => CanonicalJson::encode($leaf), array_values($leaves));
            $proof = [
                'type' => 'formy.evidence.inclusion-proof/v1',
                'environment' => config('evidence.environment'),
                'date' => $date,
                'tree_size' => count($leafBytes),
                'leaf_index' => $index,
                'leaf' => $leaves[$completionId],
                'audit_path' => array_map('bin2hex', Merkle::inclusionProof($leafBytes, (int) $index)),
            ];
            EvidenceSchema::validate($proof);

            return ['proof' => $proof, 'root' => $state['roots'][$date]['root_jws']];
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function trustBundle(): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state): array {
            $keys = [];
            foreach (['manifest', 'completion', 'inventory'] as $purpose) {
                $key = $state['keys'][$purpose];
                $keys[] = ['kid' => $key['kid'], 'purposes' => [$purpose], 'jwk' => $key['jwk'], 'not_before' => $key['not_before'], 'retired_at' => null, 'revoked_at' => null];
            }
            $bundle = ['type' => 'formy.evidence.trust-bundle/v1', 'environment' => config('evidence.environment'), 'issued_at' => $state['trust_issued_at'], 'keys' => $keys];
            TrustBundle::fromValue($bundle);

            return $bundle;
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function signLegacyRoot(string $snapshotId, int $epoch, string $rootBytes): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($snapshotId, $epoch, $rootBytes): array {
            $this->assertRunningEpoch($state, $epoch);
            $root = $this->decodeEvidence($rootBytes, 'formy.evidence.legacy-root/v1');
            if (isset($state['legacy_roots'][$snapshotId])) {
                return $state['legacy_roots'][$snapshotId];
            }
            $expectedPrevious = $state['legacy_head']['digest'] ?? null;
            if (($root['previous'] ?? null) !== $expectedPrevious) {
                throw new PlaneException(PlaneException::ERROR_CONFLICT, 'Legacy previous digest mismatch.', 409, false);
            }
            $jws = $this->sign($state, 'inventory', 'formy-evidence-legacy-root+jws', $rootBytes);
            $response = ['root' => $jws, 'digest' => Digest::of($jws)];
            $state['legacy_roots'][$snapshotId] = $response;
            $state['legacy_head'] = ['snapshot_id' => $snapshotId, 'digest' => $response['digest']];

            return $response;
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function pause(array $actor, string $reasonCode, ?string $note): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($actor, $reasonCode, $note): array {
            $this->assertActor($actor);
            $from = $state['control']['state'];
            $state['control']['state'] = 'paused';
            $state['control']['epoch']++;
            $state['control']['changed_at'] = $this->now();
            $state['control']['reason_code'] = $reasonCode;
            $state['control_log'][] = ['at' => $state['control']['changed_at'], 'action' => 'pause', 'actor' => $actor, 'from_state' => $from, 'to_state' => 'paused', 'epoch' => $state['control']['epoch'], 'reason_code' => $reasonCode, 'note_digest' => $note === null ? null : Digest::of($note)];

            return ['state' => 'paused', 'epoch' => $state['control']['epoch'], 'changed_at' => $state['control']['changed_at']];
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function resume(array $actor, string $changeRef, string $remediation, array $readiness): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($actor, $changeRef, $remediation, $readiness): array {
            $this->assertActor($actor);
            if ($state['control']['state'] === 'running') {
                return ['state' => 'running', 'epoch' => $state['control']['epoch']];
            }
            $state['control']['state'] = 'running';
            $state['control']['epoch']++;
            $state['control']['changed_at'] = $this->now();
            $state['control']['reason_code'] = null;
            $state['control_log'][] = ['at' => $state['control']['changed_at'], 'action' => 'resume', 'actor' => $actor, 'to_state' => 'running', 'epoch' => $state['control']['epoch'], 'change_ref' => $changeRef, 'remediation_digest' => Digest::of($remediation), 'readiness' => $readiness];

            return ['state' => 'running', 'epoch' => $state['control']['epoch']];
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function controlLog(?string $since = null): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(fn (array &$state): array => array_values(array_filter($state['control_log'], fn (array $entry): bool => $since === null || strcmp((string) $entry['at'], $since) >= 0)));
        $this->after(__FUNCTION__);

        return $result;
    }

    public function placeHold(string $holdId, array $scope, string $reasonCode, array $actor): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($holdId, $scope, $reasonCode, $actor): array {
            $this->assertActor($actor);
            if (($scope['type'] ?? null) === 'request') {
                $this->assertNotDeleted($state, (string) $scope['ref']);
            }
            $hold = $state['holds'][$holdId] ?? [
                'hold_id' => $holdId,
                'scope' => ['type' => (string) ($scope['type'] ?? ''), 'ref' => (string) ($scope['ref'] ?? '')],
                'reason_code' => $reasonCode,
                'placed_by' => $actor,
                'placed_at' => $this->now(),
                'released_at' => null,
                'released_by' => null,
                'release_change_ref' => null,
            ];
            $state['holds'][$holdId] = $hold;

            return $hold;
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function releaseHold(string $holdId, array $actor, string $changeRef): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($holdId, $actor, $changeRef): array {
            $this->assertActor($actor);
            if (! isset($state['holds'][$holdId])) {
                throw new PlaneException(PlaneException::ERROR_NOT_FOUND, 'Hold not found.', 404, false);
            }
            if ($state['holds'][$holdId]['released_at'] === null) {
                $state['holds'][$holdId]['released_at'] = $this->now();
                $state['holds'][$holdId]['released_by'] = $actor;
                $state['holds'][$holdId]['release_change_ref'] = $changeRef;
            }

            return $state['holds'][$holdId];
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    public function holds(): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(fn (array &$state): array => array_values($state['holds']));
        $this->after(__FUNCTION__);

        return $result;
    }

    public function requestDeletion(string $requestId, array $actor, string $reasonCode): array
    {
        $this->before(__FUNCTION__);
        $result = $this->withState(function (array &$state) use ($requestId, $actor, $reasonCode): array {
            $this->assertActor($actor);
            if (! isset($state['requests'][$requestId])) {
                throw new PlaneException(PlaneException::ERROR_NOT_FOUND, 'Request not found.', 404, false);
            }
            if ($state['requests'][$requestId]['deleted'] === null && $this->heldInState($state, $requestId)) {
                // Same as the real plane since the G09 review (F1): a held request stays readable.
                throw new PlaneException(PlaneException::ERROR_CONFLICT, 'Request is under a legal hold.', 409, true);
            }
            if ($state['requests'][$requestId]['deleted'] === null) {
                $state['requests'][$requestId]['deleted'] = $this->now();
                $state['requests'][$requestId]['delete_after'] = EvidenceTime::format(CarbonImmutable::now('UTC')->addDays((int) config('evidence.retention.lock_days', 30))->toDateTimeImmutable());
                $state['requests'][$requestId]['deletion_reason'] = $reasonCode;
                $state['requests'][$requestId]['deleted_by'] = $actor;
            }

            return ['access_revoked_at' => $state['requests'][$requestId]['deleted'], 'delete_after' => $state['requests'][$requestId]['delete_after']];
        });
        $this->after(__FUNCTION__);

        return $result;
    }

    private function heldInState(array $state, string $requestId): bool
    {
        $workspaceId = (string) ($state['requests'][$requestId]['workspace_id'] ?? '');
        foreach ($state['holds'] ?? [] as $hold) {
            if (($hold['released_at'] ?? null) !== null) {
                continue;
            }
            $type = $hold['scope']['type'] ?? null;
            $ref = (string) ($hold['scope']['ref'] ?? '');
            if (($type === 'request' && $ref === $requestId) || ($type === 'workspace' && $workspaceId !== '' && $ref === $workspaceId)) {
                return true;
            }
        }

        return false;
    }

    public function fakeReadArchive(string $requestId, string $digestHex): string
    {
        return $this->withState(function (array &$state) use ($requestId, $digestHex): string {
            $this->assertNotDeleted($state, $requestId);

            return $this->getBytes($state, $requestId, $digestHex);
        });
    }

    private function before(string $method): void
    {
        if (($this->failures[$method] ?? []) !== []) {
            throw array_shift($this->failures[$method]);
        }
    }

    private function after(string $method): void
    {
        if (($this->lostResponses[$method] ?? 0) > 0) {
            $this->lostResponses[$method]--;
            throw PlaneException::timeout();
        }
    }

    private function assertRunning(array $state): void
    {
        if (($state['control']['state'] ?? null) !== 'running') {
            throw new PlaneException(PlaneException::ERROR_PAUSED, 'Evidence plane is paused.', 423, true);
        }
    }

    private function assertRunningEpoch(array $state, int $epoch): void
    {
        $this->assertRunning($state);
        if ((int) $state['control']['epoch'] !== $epoch) {
            throw new PlaneException(PlaneException::ERROR_STALE_EPOCH, 'Evidence plane epoch is stale.', 409, true);
        }
    }

    private function assertNotDeleted(array $state, string $requestId): void
    {
        if (($state['requests'][$requestId]['deleted'] ?? null) !== null) {
            throw new PlaneException(PlaneException::ERROR_DELETED, 'Evidence request is deleted.', 423, false);
        }
    }

    private function assertActor(array $actor): void
    {
        if (! is_string($actor['id'] ?? null) || ! is_string($actor['display'] ?? null) || ! in_array($actor['role'] ?? null, EvidenceActor::ROLES, true)) {
            throw new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Invalid evidence actor.', 400, false);
        }
    }

    private function decodeEvidence(string $bytes, string $expectedType): array
    {
        try {
            $value = CanonicalJson::decodeCanonical($bytes);
            $type = EvidenceSchema::validate($value);
            if ($type !== $expectedType) {
                throw new EvidenceCoreException('schema', 'Unexpected evidence object type.');
            }

            return $this->plainJson($value);
        } catch (Throwable $e) {
            if ($e instanceof PlaneException) {
                throw $e;
            }
            throw new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Invalid evidence object.', 400, false, $e);
        }
    }

    private function sign(array $state, string $purpose, string $typ, string $payloadBytes, array $extraHeader = []): string
    {
        $key = $state['keys'][$purpose];

        return Jws::sign($typ, $payloadBytes, new SoftwareJwsSigner($key['kid'], $key['private_pem']), $this->now(), $extraHeader);
    }

    private function ensureRoot(array &$state, string $date): void
    {
        if (isset($state['roots'][$date])) {
            return;
        }
        $leaves = $this->leavesForDate($state, $date);
        $leafBytes = array_map(fn (array $leaf): string => CanonicalJson::encode($leaf), array_values($leaves));
        $rootBytes = Merkle::root($leafBytes);
        $previous = null;
        foreach ($state['roots'] as $rootDate => $root) {
            if ($rootDate < $date) {
                $previous = $root['root_digest'];
            }
        }
        $rootObject = ['type' => 'formy.evidence.inventory-root/v1', 'environment' => config('evidence.environment'), 'date' => $date, 'tree_size' => count($leafBytes), 'root' => Digest::fromHex(bin2hex($rootBytes)), 'previous_root' => $previous, 'published_at' => $this->now()];
        EvidenceSchema::validate($rootObject);
        $jws = $this->sign($state, 'inventory', 'formy-evidence-root+jws', CanonicalJson::encode($rootObject));
        $digest = Digest::of($jws);
        $state['roots'][$date] = ['root_jws' => $jws, 'root_digest' => $digest, 'tree_size' => count($leafBytes), 'root_hex' => bin2hex($rootBytes)];
        if (($state['root_head']['date'] ?? null) === null || $date > $state['root_head']['date']) {
            $state['root_head'] = ['date' => $date, 'digest' => $digest];
        }
    }

    private function ensurePastDate(string $date): void
    {
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) !== 1 || $date >= CarbonImmutable::now('UTC')->format('Y-m-d')) {
            throw new PlaneException(PlaneException::ERROR_NOT_READY, 'Inventory root is not ready.', 422, true);
        }
    }

    private function leavesForDate(array $state, string $date): array
    {
        $leaves = $state['inventory'][$date] ?? [];
        ksort($leaves, SORT_STRING);

        return $leaves;
    }

    private function now(): string
    {
        return EvidenceTime::format(CarbonImmutable::now('UTC')->toDateTimeImmutable());
    }

    private function plainJson(mixed $value): mixed
    {
        if (is_object($value) && method_exists($value, 'toArray')) {
            $value = $value->toArray();
        }
        if (is_array($value)) {
            return array_map(fn (mixed $item): mixed => $this->plainJson($item), $value);
        }

        return $value;
    }

    private function statePath(): ?string
    {
        $path = config('evidence.fake_plane.state_path');

        return $path === null || $path === '' ? null : (string) $path;
    }

    private function loadState(): void
    {
        $path = $this->statePath();
        if ($path === null) {
            return;
        }
        if (! is_dir($path)) {
            mkdir($path, 0775, true);
        }
        $file = $path . DIRECTORY_SEPARATOR . 'state.json';
        if (is_file($file)) {
            $data = json_decode(file_get_contents($file) ?: '', true);
            if (is_array($data)) {
                $this->memory = $data;
            }
        } else {
            $this->persist($this->memory);
        }
    }

    private function withState(callable $callback): mixed
    {
        $path = $this->statePath();
        if ($path === null) {
            $result = $callback($this->memory);
            return $result;
        }
        if (! is_dir($path)) {
            mkdir($path, 0775, true);
        }
        $lockPath = $path . DIRECTORY_SEPARATOR . 'state.lock';
        $lock = fopen($lockPath, 'c+');
        if ($lock === false) {
            throw new RuntimeException('Could not open fake plane lock.');
        }
        flock($lock, LOCK_EX);
        try {
            $file = $path . DIRECTORY_SEPARATOR . 'state.json';
            $state = is_file($file) ? json_decode(file_get_contents($file) ?: '', true) : $this->memory;
            if (! is_array($state)) {
                $state = $this->freshState();
            }
            $result = $callback($state);
            $this->memory = $state;
            $this->persist($state);

            return $result;
        } finally {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }

    private function persist(array $state): void
    {
        $path = $this->statePath();
        if ($path === null) {
            return;
        }
        if (! is_dir($path)) {
            mkdir($path, 0775, true);
        }
        $file = $path . DIRECTORY_SEPARATOR . 'state.json';
        $tmp = $file . '.tmp.' . getmypid();
        file_put_contents($tmp, json_encode($state, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
        rename($tmp, $file);
    }

    private function putBytes(array &$state, string $requestId, string $hex, string $bytes): void
    {
        $path = $this->statePath();
        if ($path === null) {
            $state['object_bytes'][$requestId][$hex] = base64_encode($bytes);
            return;
        }
        $dir = $path . DIRECTORY_SEPARATOR . 'objects' . DIRECTORY_SEPARATOR . $requestId;
        if (! is_dir($dir)) {
            mkdir($dir, 0775, true);
        }
        file_put_contents($dir . DIRECTORY_SEPARATOR . $hex, $bytes);
    }

    private function getBytes(array $state, string $requestId, string $hex): string
    {
        $path = $this->statePath();
        if ($path === null) {
            $encoded = $state['object_bytes'][$requestId][$hex] ?? null;
            if (! is_string($encoded)) {
                throw new PlaneException(PlaneException::ERROR_NOT_FOUND, 'Object bytes not found.', 404, false);
            }

            return base64_decode($encoded, true) ?: '';
        }
        $file = $path . DIRECTORY_SEPARATOR . 'objects' . DIRECTORY_SEPARATOR . $requestId . DIRECTORY_SEPARATOR . $hex;
        if (! is_file($file)) {
            throw new PlaneException(PlaneException::ERROR_NOT_FOUND, 'Object bytes not found.', 404, false);
        }

        return file_get_contents($file) ?: '';
    }

    private function freshState(): array
    {
        $now = $this->now();
        $state = [
            'control' => ['state' => 'running', 'epoch' => 1, 'changed_at' => $now, 'reason_code' => null],
            'control_log' => [], 'leases' => [], 'requests' => [], 'workspace_requests' => [], 'completions' => [], 'deliveries' => [],
            'inventory' => [], 'proof_index' => [], 'roots' => [], 'root_head' => ['date' => null, 'digest' => null], 'holds' => [], 'legacy_roots' => [], 'object_bytes' => [],
            'legacy_head' => ['snapshot_id' => null, 'digest' => null],
            'trust_issued_at' => $now, 'keys' => [],
        ];
        foreach (['manifest', 'completion', 'inventory'] as $purpose) {
            $state['keys'][$purpose] = $this->generateKey($purpose, $now);
        }

        return $state;
    }

    private function generateKey(string $purpose, string $now): array
    {
        $last = null;
        for ($attempt = 0; $attempt < 10; $attempt++) {
            $key = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'secp384r1']);
            if ($key === false || openssl_pkey_export($key, $privatePem) !== true) {
                continue;
            }
            $details = openssl_pkey_get_details($key);
            if (! is_array($details) || ! is_string($details['key'] ?? null)) {
                continue;
            }
            try {
                $jwk = P384::pemToJwk($details['key']);
                $month = substr($now, 0, 7);

                return [
                    'purpose' => $purpose,
                    'kid' => TrustBundle::computeKid((string) config('evidence.environment'), $purpose, $month, P384::jwkToSpkiDer($jwk)),
                    'jwk' => $jwk,
                    'private_pem' => $privatePem,
                    'not_before' => $month . '-01T00:00:00.000Z',
                ];
            } catch (Throwable $e) {
                $last = $e;
            }
        }

        throw new RuntimeException('Could not generate fake plane key.', 0, $last);
    }
}
