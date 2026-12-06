<?php

namespace App\Services\Evidence\Plane;

interface EvidencePlane
{
    public function lease(): PlaneLease;
    public function status(): array;
    public function intake(string $requestId, string $workspaceId, array $objects): array;
    public function upload(array $upload, string $bytes): void;
    public function submitManifest(string $requestId, int $epoch, string $manifestBytes): array;
    public function publishCompletion(string $requestId, string $completionId, int $epoch, string $payloadBytes): array;
    public function lookupCompletion(string $completionId): array;
    public function submitDelivery(string $completionId, int $epoch, string $deliveryBytes): array;
    public function objectUrl(string $requestId, string $digestHex): array;
    public function root(string $date): array;
    public function proof(string $completionId): array;
    public function trustBundle(): array;
    public function signLegacyRoot(string $snapshotId, int $epoch, string $rootBytes): array;
    public function pause(array $actor, string $reasonCode, ?string $note): array;
    /**
     * The real plane accepts resume() and releaseHold() only from the operator role since
     * the G09 review (F1), so the app never calls them on it; the owner runs
     * scripts/evidence-operator.sh. FakeEvidencePlane keeps them so tests can act as the
     * operator.
     */
    public function resume(array $actor, string $changeRef, string $remediation, array $readiness): array;
    public function controlLog(?string $since = null): array;
    public function placeHold(string $holdId, array $scope, string $reasonCode, array $actor): array;
    public function releaseHold(string $holdId, array $actor, string $changeRef): array;
    public function holds(): array;
    public function requestDeletion(string $requestId, array $actor, string $reasonCode): array;
}
