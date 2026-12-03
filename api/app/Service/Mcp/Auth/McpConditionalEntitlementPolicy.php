<?php

namespace App\Service\Mcp\Auth;

use App\Service\Mcp\Contracts\OperationContract;

interface McpConditionalEntitlementPolicy extends McpEntitlementPolicy
{
    /** Closed, canonical input only. False is restricted to a direct local read. */
    public function requiresNativeEntitlements(OperationContract $operation, array $arguments): bool;
}
