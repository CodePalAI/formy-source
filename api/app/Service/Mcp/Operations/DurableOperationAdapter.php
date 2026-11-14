<?php

namespace App\Service\Mcp\Operations;

use App\Service\Mcp\Auth\McpPolicyContext;
use stdClass;

/** Explicit worker capability; admission, approval and result entrypoints remain live-only. */
interface DurableOperationAdapter extends OperationAdapter
{
    public function lockTargets(McpPolicyContext $context, stdClass $arguments, ?SemanticProposal $proposal): void;

    public function revalidateDispatch(McpPolicyContext $context, SemanticProposal $proposal, stdClass $committedResult): void;
}
