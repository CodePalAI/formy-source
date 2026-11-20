<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Transport\McpCatalogCursor;
use App\Service\Mcp\Transport\McpRequestContext;
use App\Service\Mcp\Transport\McpToolCallHandler;
use App\Service\Mcp\Transport\McpTransportLimits;
use Illuminate\Contracts\Container\Container;
use Illuminate\Http\Request;
use Laravel\Mcp\Exceptions\JsonRpcException;
use Laravel\Mcp\Server\Contracts\Method;
use Laravel\Mcp\Server\ServerContext;
use Laravel\Mcp\Transport\JsonRpcRequest;
use Laravel\Mcp\Transport\JsonRpcResponse;
use LogicException;

final readonly class ListFormyMcpTools implements Method
{
    public function __construct(
        private Request $httpRequest,
        private McpCredentialValidator $credentials,
        private McpRuntimeCatalog $catalog,
        private McpReadDiscovery $discovery,
        private McpCatalogCursor $cursors,
        private McpTransportLimits $limits,
        private Container $container,
        private McpRuntimeLimits $runtimeLimits,
    ) {
    }

    public function handle(JsonRpcRequest $request, ServerContext $context): JsonRpcResponse
    {
        $credential = McpCredentialContext::fromRequest($this->httpRequest);
        $visibility = $this->container->bound(McpToolCallHandler::class)
            ? $this->discovery->visibility($credential, $this->catalog->discoveryBindings()) : [];

        return $this->credentials->withLocked(
            $credential,
            fn (McpCredentialContext $fresh): JsonRpcResponse => $this->catalogue($request, $fresh, $visibility),
        );
    }

    private function catalogue(JsonRpcRequest $request, McpCredentialContext $credential, array $visibility): JsonRpcResponse
    {
        $http = McpRequestContext::fromRequest($this->httpRequest);
        $tools = $this->container->bound(McpToolCallHandler::class) ? $this->catalog->descriptors($credential, $visibility) : [];
        if (count($tools) > $this->limits->maxCatalogItems || $http->pageSize === null || $http->catalogOffset === null) {
            throw new LogicException('MCP catalogue requires bounded validated pagination.');
        }
        $snapshot = hash('sha256', json_encode([
            'authority' => $credential->authorityFingerprint(),
            'tools' => $tools,
            'page_size' => $http->pageSize,
            'response_bytes' => $this->runtimeLimits->maxResponseBytes,
        ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
        if ($http->catalogOffset > 0
            && ($http->catalogSnapshot === null || !hash_equals($snapshot, $http->catalogSnapshot) || $http->catalogOffset >= count($tools))) {
            throw new JsonRpcException('Catalogue changed; restart discovery.', -32602, $request->id);
        }
        $result = ['tools' => array_slice($tools, $http->catalogOffset, $http->pageSize)];
        $next = $http->catalogOffset + $http->pageSize;
        if ($next < count($tools)) {
            $result['nextCursor'] = $this->cursors->encode($next, $snapshot);
        }
        $this->credentials->revalidate($credential);

        return new McpCatalogResponse(
            $request->id,
            $result,
            $http->catalogOffset,
            $snapshot,
            $this->cursors,
            $this->runtimeLimits,
        );
    }
}
