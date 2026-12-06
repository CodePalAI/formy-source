<?php

namespace App\Service\Mcp\Auth;

use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Operations\SemanticProposal;
use stdClass;

interface McpRetainedReadPolicy extends McpOperationPolicy
{
    public function lockRetainedAuthorization(
        McpCredentialContext $context,
        OperationContract $operation,
        SemanticProposal $proposal,
        stdClass $committedResult,
        McpOperationAuthorization $originalRequirements,
    ): void;

    /** Original requirements remain mandatory; this returns additional current read requirements. */
    public function authorizeRetained(
        McpCredentialContext $context,
        OperationContract $operation,
        array $arguments,
        SemanticProposal $proposal,
        stdClass $committedResult,
        McpOperationAuthorization $originalRequirements,
    ): McpOperationAuthorization;
}
