<?php

namespace App\Service\Mcp\Operations;

use App\Service\Mcp\Auth\McpCredentialContext;
use stdClass;

interface RetainedResultAdapter extends OperationAdapter
{
    public function lockResultTargets(
        McpCredentialContext $context,
        SemanticProposal $proposal,
        stdClass $committedResult,
    ): void;

    public function revalidateResult(
        McpCredentialContext $context,
        SemanticProposal $proposal,
        stdClass $committedResult,
    ): void;
}
