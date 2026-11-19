<?php

namespace App\Service\Mcp\Auth;

use App\Service\Mcp\Contracts\OperationContract;

interface McpExecutionPolicy extends McpOperationPolicy
{
    /**
     * Lock actual relevant authorization/entitlement rows after sorted target roots.
     * Authorize again afterwards, using current uncached facts. Bind relevant
     * entitlement revisions in the immutable proposal and revalidate dispatch.
     */
    public function lockAuthorization(McpPolicyContext $context, OperationContract $operation, array $arguments): void;
}
