<?php

namespace App\Services\Evidence\Plane;

/**
 * Bound where the fake plane is refused (production) but no real plane is configured
 * yet, i.e. before the application is connected to the evidence plane. Every call
 * fails the way an unreachable plane does, which callers already handle, instead of
 * failing every request that merely resolves a service depending on the plane.
 */
final class UnavailableEvidencePlane implements EvidencePlane
{
    public function lease(): PlaneLease
    {
        throw $this->notConfigured();
    }

    public function status(): array
    {
        throw $this->notConfigured();
    }

    public function intake(string $requestId, string $workspaceId, array $objects): array
    {
        throw $this->notConfigured();
    }

    public function upload(array $upload, string $bytes): void
    {
        throw $this->notConfigured();
    }

    public function submitManifest(string $requestId, int $epoch, string $manifestBytes): array
    {
        throw $this->notConfigured();
    }

    public function publishCompletion(string $requestId, string $completionId, int $epoch, string $payloadBytes): array
    {
        throw $this->notConfigured();
    }

    public function lookupCompletion(string $completionId): array
    {
        throw $this->notConfigured();
    }

    public function submitDelivery(string $completionId, int $epoch, string $deliveryBytes): array
    {
        throw $this->notConfigured();
    }

    public function objectUrl(string $requestId, string $digestHex): array
    {
        throw $this->notConfigured();
    }

    public function root(string $date): array
    {
        throw $this->notConfigured();
    }

    public function proof(string $completionId): array
    {
        throw $this->notConfigured();
    }

    public function trustBundle(): array
    {
        throw $this->notConfigured();
    }

    public function signLegacyRoot(string $snapshotId, int $epoch, string $rootBytes): array
    {
        throw $this->notConfigured();
    }

    public function pause(array $actor, string $reasonCode, ?string $note): array
    {
        throw $this->notConfigured();
    }

    public function resume(array $actor, string $changeRef, string $remediation, array $readiness): array
    {
        throw $this->notConfigured();
    }

    public function controlLog(?string $since = null): array
    {
        throw $this->notConfigured();
    }

    public function placeHold(string $holdId, array $scope, string $reasonCode, array $actor): array
    {
        throw $this->notConfigured();
    }

    public function releaseHold(string $holdId, array $actor, string $changeRef): array
    {
        throw $this->notConfigured();
    }

    public function holds(): array
    {
        throw $this->notConfigured();
    }

    public function requestDeletion(string $requestId, array $actor, string $reasonCode): array
    {
        throw $this->notConfigured();
    }

    private function notConfigured(): PlaneException
    {
        return PlaneException::unavailable('Evidence plane is not configured.');
    }
}
