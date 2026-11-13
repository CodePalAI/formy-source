<?php

namespace App\Service\Mcp\Auth;

use App\Service\Mcp\Contracts\OperationContract;

interface McpOperationPolicy
{
    /**
     * Load and authorize every object, current role and domain entitlement.
     * Throw on denial; derive fields, sensitive usage and risk from server state,
     * never caller flags. An authorization result is not human approval.
     */
    public function authorize(
        McpPolicyContext $credential,
        OperationContract $operation,
        array $arguments,
    ): McpOperationAuthorization;
}
