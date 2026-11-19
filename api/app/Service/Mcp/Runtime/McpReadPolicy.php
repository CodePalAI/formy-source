<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Schemas\SafeContractValidator;
use LogicException;

final readonly class McpReadPolicy implements McpOperationPolicy
{
    public function __construct(
        private McpReadAdapter $adapter,
        private SafeContractValidator $contracts,
        private bool $requiresFields,
    ) {
    }

    public function authorize(McpPolicyContext $credential, OperationContract $operation, array $arguments): McpOperationAuthorization
    {
        if (!$credential instanceof McpCredentialContext) {
            throw new McpOAuthException('access_denied', 403);
        }
        if ($operation->id !== $this->adapter->operation()->value || !$this->adapter->ready()) {
            throw McpRuntimeFailure::unavailable();
        }
        $input = $this->contracts->inputShape($operation->id, (object) $arguments);
        if (!$this->requiresFields) {
            $input = $this->contracts->input($operation->id, $input);
        }
        $authorization = $this->adapter->authorize($credential, $input);
        if ($authorization->targets === []) {
            throw new LogicException('MCP reads require an explicit authorization target.');
        }

        return $authorization;
    }
}
