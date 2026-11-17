<?php

namespace App\Service\Mcp\Runtime;

use App\Models\User;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Transport\McpRequestContext;
use App\Service\Mcp\Transport\McpRequestValidator;
use App\Service\Mcp\Transport\McpToolCallHandler;
use Illuminate\Http\Request;
use Laravel\Mcp\Exceptions\JsonRpcException;
use Laravel\Mcp\Server\ServerContext;
use Laravel\Mcp\Transport\JsonRpcRequest;
use Laravel\Mcp\Transport\JsonRpcResponse;
use LogicException;
use stdClass;

final readonly class McpReadDispatcher implements McpToolCallHandler
{
    public function __construct(
        private Request $httpRequest,
        private McpRequestValidator $requests,
        private McpCredentialValidator $credentials,
        private McpGrantAuthorizer $authorizer,
        private McpOperationPolicies $policies,
        private McpReadRegistry $registry,
        private SafeContractValidator $contracts,
        private ResultEnvelope $results,
    ) {
    }

    public function handle(JsonRpcRequest $request, ServerContext $context): JsonRpcResponse
    {
        $credential = $this->credentials->revalidate(McpCredentialContext::fromRequest($this->httpRequest));
        $http = McpRequestContext::fromRequest($this->httpRequest);
        $arguments = $this->requests->toolArguments($this->httpRequest);
        $binding = $this->registry->tool($http->toolName ?? throw new LogicException('MCP tool calls require a validated tool name.'), $this->policies);
        if ($binding === null) {
            throw new JsonRpcException('Unknown tool.', -32602, $request->id);
        }

        return McpToolResponse::run($request, function () use ($credential, $binding, $arguments): stdClass {
            $arguments = $this->contracts->inputShape($binding->operation->id, $arguments);
            if ($binding->adapter instanceof McpEntitledReadAdapter && ! $binding->adapter->readyFor($arguments)) {
                throw McpRuntimeFailure::unavailable();
            }

            return $this->authorizer->executeDirect(
                $credential,
                $binding->operation->id,
                get_object_vars($arguments),
                function (User $actor, McpCredentialContext $fresh, McpOperationAuthorization $authorization) use ($binding, $arguments): stdClass {
                    $read = $binding->adapter->read($fresh, $arguments, $authorization);
                    if ($binding->schema->requiresFields && $read->fields === null) {
                        throw new ContractViolation(ErrorCode::InvalidOutput);
                    }
                    $validatedArguments = $this->contracts->input($binding->operation->id, $arguments, $read->fields);
                    $result = $this->results->make($binding->operation->id, 'read', $read->data, $read->fields, $validatedArguments);
                    $final = $this->credentials->revalidate($fresh);
                    if (!hash_equals($fresh->authorityFingerprint(), $final->authorityFingerprint())) {
                        throw new McpOAuthException('invalid_token', 401);
                    }

                    return $result;
                },
            );

        });
    }
}
