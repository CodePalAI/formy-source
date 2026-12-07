<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Plans\EntitlementReadSet;
use stdClass;

interface McpEntitledReadAdapter extends McpReadAdapter
{
    public function requiresNativeEntitlements(stdClass $arguments): bool;

    /** Capability only, after canonical inputShape validation; no locks or native fact reads. */
    public function readyFor(stdClass $arguments): bool;

    public function entitlementReadSet(stdClass $arguments): EntitlementReadSet;

    public function requiresNativeDiscovery(): bool;

    /** Bounded candidate discovery only, without locks, callbacks or entitlement decisions. */
    public function discoveryWorkspaceIds(McpCredentialContext $credential): array;

    /** Requires a genuine complete WorkspaceRead scope for this workspace. */
    public function discoverableIn(McpCredentialContext $credential, int $workspaceId): bool;
}
