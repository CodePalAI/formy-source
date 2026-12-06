<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpClientRepository;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpEntitlementLifecycleLocks;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Support\Facades\DB;
use LogicException;

final readonly class McpReadDiscovery
{
    public function __construct(
        private McpCredentialValidator $credentials,
        private McpClientRepository $clients,
        private McpOperationPolicies $policies,
        private NativeEntitlementRoots $roots,
        private NativeEntitlementCapabilities $capabilities,
    ) {
    }

    /**
     * @param list<McpReadBinding> $bindings
     * @return array<string, bool> Code-only hints, never later authority.
     */
    public function visibility(McpCredentialContext $credential, array $bindings): array
    {
        $this->assertEntry();
        $credential = $this->credentials->revalidate($credential);
        if (! array_is_list($bindings) || count($bindings) > count(McpReadOperation::cases())) {
            throw new LogicException('Native read discovery requires bounded registered bindings.');
        }
        $visible = [];
        foreach ($bindings as $binding) {
            if (! $binding instanceof McpReadBinding
                || ! $this->policies->has($binding->operation->id)
                || $this->policies->forOperation($binding->operation->id) !== $binding->policy) {
                throw new LogicException('Native read discovery requires the registered policy identity.');
            }
            if (! $binding->adapter instanceof McpEntitledReadAdapter || ! $binding->adapter->requiresNativeDiscovery()) {
                continue;
            }
            if (array_key_exists($binding->operation->id, $visible)) {
                throw new LogicException('Native read discovery requires unique bindings.');
            }
            $visible[$binding->operation->id] = $binding->adapter->ready()
                && $this->capabilities->supports(EntitlementProfile::WorkspaceRead)
                && $this->discoverable($credential, $binding->adapter);
        }
        $this->credentials->revalidate($credential);
        ksort($visible);

        return $visible;
    }

    /** Domain predicate only; visibility() separately enforces compiled exposure readiness. */
    public function discoverable(McpCredentialContext $credential, McpEntitledReadAdapter $adapter): bool
    {
        $this->assertEntry();
        if (! $adapter->requiresNativeDiscovery()) {
            throw new LogicException('Plan-independent catalogue discovery must not acquire native roots.');
        }
        $credential = $this->credentials->revalidate($credential);
        $workspaceIds = $adapter->discoveryWorkspaceIds($credential);
        foreach ($workspaceIds as $workspaceId) {
            try {
                $visible = $this->roots->run(
                    new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$workspaceId]),
                    [$credential->actor()->id],
                    function () use ($credential, $adapter, $workspaceId): bool {
                        $fresh = $this->credentials->revalidate($credential);
                        $visible = $adapter->discoverableIn($fresh, $workspaceId);
                        $this->credentials->revalidate($fresh);

                        return $visible;
                    },
                    new McpEntitlementLifecycleLocks($credential, $this->clients),
                );
            } catch (EntitlementException $exception) {
                throw McpAuthorityPhases::entitlementFailure($exception);
            }
            if ($visible) {
                return true;
            }
        }

        return false;
    }

    private function assertEntry(): void
    {
        if (DB::transactionLevel() !== 0 || $this->roots->current() !== null) {
            throw new OperationException(OperationFailure::InvalidState);
        }
    }
}
