<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Operations\OperationLedger;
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

final readonly class McpRuntimeDispatcher implements McpToolCallHandler
{
    public function __construct(
        private Request $httpRequest,
        private McpRequestValidator $requests,
        private McpCredentialValidator $credentials,
        private McpReadRegistry $reads,
        private McpOperationPolicies $policies,
        private McpReadDispatcher $readDispatcher,
        private McpRuntimeCatalog $catalog,
        private OperationLedger $ledger,
    ) {
    }

    public function handle(JsonRpcRequest $request, ServerContext $context): JsonRpcResponse
    {
        $http = McpRequestContext::fromRequest($this->httpRequest);
        $name = $http->toolName ?? throw new LogicException('MCP tool calls require an original validated name.');
        if ($this->reads->tool($name, $this->policies) !== null) {
            return $this->readDispatcher->handle($request, $context);
        }
        $credential = $this->credentials->revalidate(McpCredentialContext::fromRequest($this->httpRequest));
        $arguments = $this->requests->toolArguments($this->httpRequest);
        $operation = $this->catalog->operation($name, $credential);
        $record = $this->catalog->record($name, $credential);
        if ($operation === null && $record === null) {
            throw new JsonRpcException('Unknown tool.', -32602, $request->id);
        }
        if ($operation !== null && $record !== null) {
            throw new LogicException('MCP operation and record tool names must be disjoint.');
        }

        return McpToolResponse::run($request, function () use ($credential, $arguments, $operation, $record): stdClass {
            if ($operation !== null) {
                $invocation = $operation->select($arguments);
                $outcome = $this->ledger->startDurableProjected(
                    $credential,
                    $invocation->binding->operation->id,
                    $invocation->arguments,
                    $invocation->arguments->idempotency_key,
                );

                return $invocation->binding->output->make($outcome->receipt, $outcome->approval, $outcome->result);
            }
            $input = $record->input($arguments);
            $authorized = match ($record->operation->id) {
                'operations.status' => $this->ledger->status($credential, $input->operation_id),
                'operations.result' => $this->ledger->result($credential, $input->operation_id),
                default => throw new LogicException('Only reviewed read-only operation records may be dispatched.'),
            };

            return $record->make($input, $authorized);
        });
    }
}
