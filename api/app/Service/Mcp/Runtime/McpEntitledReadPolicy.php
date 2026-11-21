<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpConditionalEntitlementPolicy;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Plans\EntitlementReadSet;
use stdClass;

final readonly class McpEntitledReadPolicy implements McpConditionalEntitlementPolicy
{
    private McpReadPolicy $reads;

    public function __construct(
        private McpEntitledReadAdapter $adapter,
        private SafeContractValidator $contracts,
        bool $requiresFields,
    ) {
        $this->reads = new McpReadPolicy($adapter, $contracts, $requiresFields);
    }

    public function requiresNativeEntitlements(OperationContract $operation, array $arguments): bool
    {
        return $this->adapter->requiresNativeEntitlements($this->input($operation, $arguments));
    }

    public function entitlementReadSet(
        OperationContract $operation,
        array $arguments,
        ?SemanticProposal $proposal,
        McpAuthorityPhase $phase,
        ?stdClass $committedResult = null,
    ): EntitlementReadSet {
        $input = $this->input($operation, $arguments);
        if ($phase !== McpAuthorityPhase::Direct || $proposal !== null || $committedResult !== null
            || ! $this->adapter->requiresNativeEntitlements($input)) {
            throw McpRuntimeFailure::unavailable();
        }

        return $this->adapter->entitlementReadSet($input);
    }

    public function authorize(McpPolicyContext $credential, OperationContract $operation, array $arguments): McpOperationAuthorization
    {
        return $this->reads->authorize($credential, $operation, $arguments);
    }

    private function input(OperationContract $operation, array $arguments): stdClass
    {
        if ($operation->id !== $this->adapter->operation()->value) {
            throw McpRuntimeFailure::unavailable();
        }

        return $this->contracts->inputShape($operation->id, (object) $arguments);
    }
}
