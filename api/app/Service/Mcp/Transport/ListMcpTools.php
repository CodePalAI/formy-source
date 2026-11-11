<?php

namespace App\Service\Mcp\Transport;

use Illuminate\Http\Request;
use Laravel\Mcp\Exceptions\JsonRpcException;
use Laravel\Mcp\Server\Contracts\Method;
use Laravel\Mcp\Server\ServerContext;
use Laravel\Mcp\Transport\JsonRpcRequest;
use Laravel\Mcp\Transport\JsonRpcResponse;
use LogicException;

final readonly class ListMcpTools implements Method
{
    public function __construct(
        private Request $httpRequest,
        private McpTransportLimits $limits,
        private McpCatalogCursor $cursors,
    ) {
    }

    public function handle(JsonRpcRequest $request, ServerContext $context): JsonRpcResponse
    {
        $validated = McpRequestContext::fromRequest($this->httpRequest);
        $tools = $context->tools()->values();
        if ($tools->count() > $this->limits->maxCatalogItems) {
            throw new LogicException('MCP tool catalogue exceeds the configured transport limit.');
        }
        if ($validated->catalogOffset === null || $validated->pageSize === null) {
            throw new LogicException('MCP catalogue pagination requires a validated request.');
        }
        if ($validated->catalogOffset > 0 && $validated->catalogOffset >= $tools->count()) {
            throw new JsonRpcException('Catalogue cursor is no longer valid; restart discovery.', -32602, $request->id);
        }

        $result = ['tools' => $tools->slice($validated->catalogOffset, $validated->pageSize)->values()->toArray()];
        $next = $validated->catalogOffset + $validated->pageSize;
        if ($next < $tools->count()) {
            $result['nextCursor'] = $this->cursors->encode($next);
        }

        return JsonRpcResponse::result($request->id, $result);
    }
}
