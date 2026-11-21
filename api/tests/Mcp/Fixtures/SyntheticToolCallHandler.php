<?php

namespace Tests\Mcp\Fixtures;

use App\Service\Mcp\Transport\McpToolCallHandler;
use Laravel\Mcp\Server\Methods\CallTool;
use Laravel\Mcp\Server\ServerContext;
use Laravel\Mcp\Transport\JsonRpcRequest;
use Laravel\Mcp\Transport\JsonRpcResponse;

class SyntheticToolCallHandler implements McpToolCallHandler
{
    public int $calls = 0;

    public function handle(JsonRpcRequest $request, ServerContext $context): iterable|JsonRpcResponse
    {
        $this->calls++;

        return (new CallTool())->handle($request, $context);
    }
}
