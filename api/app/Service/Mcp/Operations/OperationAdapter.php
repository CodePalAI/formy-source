<?php

namespace App\Service\Mcp\Operations;

use App\Service\Mcp\Auth\McpCredentialContext;
use stdClass;

interface OperationAdapter
{
    public function operationId(): string;

    public function version(): int;

    public function validate(stdClass $arguments): stdClass;

    /** Lock all workspaces, then forms, in ascending order. No ledger locks or effects. */
    public function lockTargets(McpCredentialContext $context, stdClass $arguments, ?SemanticProposal $proposal): void;

    /** Resolve exact semantics without writes, provider requests, or quota consumption. */
    public function prepare(McpCredentialContext $context, stdClass $arguments): SemanticProposal;

    /** Recompute only the frozen selection; never re-expand the original filter. */
    public function refresh(McpCredentialContext $context, SemanticProposal $proposal): SemanticProposal;

    /** Pure first-party projection of exact consequences. No provider credentials. */
    public function preview(McpCredentialContext $context, SemanticProposal $proposal): stdClass;

    /** Database-only domain changes, using the caller's transaction. No dispatch/network. */
    public function commit(McpCredentialContext $context, SemanticProposal $proposal, string $operationId): stdClass;

    /** Validate frozen scope, current rights/cost and any precisely recorded self-written revisions. */
    public function revalidateDispatch(McpCredentialContext $context, SemanticProposal $proposal, stdClass $committedResult): void;

    /** Recheck live field/disclosure policy and allowlist every returned property. */
    public function projectResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $result): stdClass;
}
