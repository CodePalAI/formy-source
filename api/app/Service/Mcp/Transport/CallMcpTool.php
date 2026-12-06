<?php

namespace App\Service\Mcp\Transport;

use Laravel\Mcp\Server\Contracts\Method;
use Laravel\Mcp\Server\ServerContext;
use Laravel\Mcp\Transport\JsonRpcRequest;
use Laravel\Mcp\Transport\JsonRpcResponse;

final readonly class CallMcpTool implements Method
{
    public function __construct(private McpToolCallHandler $handler)
    {
    }

    public function handle(JsonRpcRequest $request, ServerContext $context): iterable|JsonRpcResponse
    {
        return $this->handler->handle($request, $context);
    }
}
