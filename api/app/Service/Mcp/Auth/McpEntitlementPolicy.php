<?php

namespace App\Service\Mcp\Auth;

use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Plans\EntitlementReadSet;
use stdClass;

interface McpEntitlementPolicy extends McpOperationPolicy
{
    /** Discovery only: no locks, side effects, approval consumption or authority. */
    public function entitlementReadSet(
        OperationContract $operation,
        array $arguments,
        ?SemanticProposal $proposal,
        McpAuthorityPhase $phase,
        ?stdClass $committedResult = null,
    ): EntitlementReadSet;
}
