<?php

namespace App\Service\Mcp\Transport;

use Illuminate\Http\Request;
use Laravel\Mcp\Server\Contracts\Method;
use Laravel\Mcp\Server\ServerContext;
use Laravel\Mcp\Transport\JsonRpcRequest;
use Laravel\Mcp\Transport\JsonRpcResponse;

final readonly class InitializeMcpProtocol implements Method
{
    public function __construct(private Request $httpRequest)
    {
    }

    public function handle(JsonRpcRequest $request, ServerContext $context): JsonRpcResponse
    {
        return JsonRpcResponse::result($request->id, [
            'protocolVersion' => McpRequestContext::fromRequest($this->httpRequest)->protocolVersion,
            'capabilities' => $context->serverCapabilities,
            'serverInfo' => $context->implementation->toArray(),
            'instructions' => $context->instructions,
        ]);
    }
}
