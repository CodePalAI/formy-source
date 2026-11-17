<?php

namespace App\Service\Mcp\Transport;

use Illuminate\Http\Request;
use Laravel\Mcp\Server;
use Laravel\Mcp\Server\Attributes\Cacheable;
use Laravel\Mcp\Server\Contracts\Transport;
use Laravel\Mcp\Server\Methods\Discover;
use Laravel\Mcp\Server\Methods\Ping;
use Laravel\Mcp\Server\ServerContext;
use Laravel\Mcp\Transport\JsonRpcRequest;
use Laravel\Mcp\Transport\JsonRpcResponse;
use LogicException;

abstract class GuardedMcpServer extends Server
{
    private readonly McpRequestContext $httpContext;

    public function __construct(
        Transport $transport,
        Request $request,
        private readonly McpTransportPolicy $policy,
        private readonly McpTransportLimits $limits,
    ) {
        parent::__construct($transport);
        $this->httpContext = McpRequestContext::fromRequest($request);
        $this->methods = [
            'initialize' => InitializeMcpProtocol::class,
            'server/discover' => Discover::class,
            'ping' => Ping::class,
            'tools/list' => ListMcpTools::class,
            'tools/call' => CallMcpTool::class,
        ];
    }

    final public function handle(string $rawMessage): void
    {
        if (!hash_equals($this->httpContext->bodyHash, hash('sha256', $rawMessage))) {
            throw new LogicException('The MCP request changed after transport validation.');
        }

        parent::handle($rawMessage);
    }

    final public function createContext(): ServerContext
    {
        $context = parent::createContext();
        $context->supportedProtocolVersions = $this->policy->supportedVersions();
        $context->serverCapabilities = [self::CAPABILITY_TOOLS => ['listChanged' => false]];
        $context->maxPaginationLength = $this->limits->maxPageSize;
        $context->defaultPaginationLength = $this->limits->defaultPageSize;

        return $context;
    }

    protected function send(JsonRpcResponse $response, ServerContext $context, ?JsonRpcRequest $request = null): void
    {
        if ($this->httpContext->modern) {
            parent::send($response, $context, $request);

            return;
        }

        // Do not add 2026 resultType, cache hints or per-request server metadata
        // to a response negotiated under the stateless 2025 compatibility path.
        $this->transport->send($response->toJson());
    }

    final protected function resolveCacheHints(JsonRpcRequest $request, ServerContext $context): array
    {
        return in_array($request->method, self::CACHEABLE_METHODS, true)
            ? (new Cacheable())->toArray()
            : [];
    }
}
