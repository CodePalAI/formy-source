<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpConnection;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Plans\EntitlementLifecycleLocks;
use App\Service\Plans\NativeEntitlementRoots;

final readonly class McpEntitlementLifecycleLocks implements EntitlementLifecycleLocks
{
    public function __construct(
        private McpPolicyContext $context,
        private McpClientRepository $clients,
        private ?McpAuthoritySnapshot $snapshot = null,
    ) {
    }

    public function binding(): string
    {
        return self::identity($this->context);
    }

    public static function identity(McpPolicyContext $context): string
    {
        $ids = $context->identifiers();

        return hash('sha256', json_encode([
            'user_id' => $ids['user_id'], 'connection_id' => $ids['connection_id'], 'client_id' => $ids['client_id'],
        ], JSON_THROW_ON_ERROR));
    }

    public function acquire(): void
    {
        $scope = app(NativeEntitlementRoots::class)->current();
        if ($scope !== null) {
            if ($scope->lifecycleBinding() !== $this->binding()) {
                throw new OperationException(OperationFailure::InvalidState);
            }
            $scope->assertUser($this->context->actor()->id);
            $this->snapshot?->assertCurrent();

            return;
        }
        $ids = $this->context->identifiers();
        $connection = McpConnection::query()->whereKey($ids['connection_id'])
            ->where('user_id', $ids['user_id'])->lockForUpdate()->first();
        if ($connection === null || $this->clients->lockActive($ids['client_id']) === null) {
            throw new OperationException(OperationFailure::Revoked);
        }
        $this->snapshot?->assertCurrent();
    }
}
