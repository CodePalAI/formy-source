<?php

namespace App\Service\Mcp\Auth;

use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\OperationRegistry;
use LogicException;

final class McpOperationPolicies
{
    /** @var array<string, McpOperationPolicy> */
    private array $policies = [];

    public function register(string $operationId, McpOperationPolicy $policy): void
    {
        $operation = OperationRegistry::application()->get($operationId);
        if (isset($this->policies[$operationId]) || $operation->classification === Classification::Excluded) {
            throw new LogicException('MCP operation policy cannot replace or promote an existing boundary.');
        }
        $this->policies[$operationId] = $policy;
    }

    public function forOperation(string $operationId): McpOperationPolicy
    {
        return $this->policies[$operationId] ?? throw new McpOAuthException('operation_policy_unavailable', 403);
    }

    public function has(string $operationId): bool
    {
        return isset($this->policies[$operationId]);
    }
}
