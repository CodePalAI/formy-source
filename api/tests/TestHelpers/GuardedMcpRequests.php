<?php

namespace Tests\TestHelpers;

use App\Http\Middleware\Mcp\ValidateMcpHttpRequest;
use App\Service\Mcp\Transport\McpToolCallHandler;
use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Laravel\Mcp\Facades\Mcp;
use Tests\Mcp\Fixtures\GuardedProtocolServer;
use Tests\Mcp\Fixtures\SyntheticToolCallHandler;

trait GuardedMcpRequests
{
    use McpProtocolRequests;

    protected function mcpFixturePath(): string
    {
        return '/__tests/mcp-guarded';
    }

    protected function registerGuardedMcpFixture(): void
    {
        config(['app.debug' => false]);
        Http::preventStrayRequests();
        app()->instance(McpTransportPolicy::class, new McpTransportPolicy(
            allowedOrigins: ['https://client.example.test']
        ));
        app()->instance(McpTransportLimits::class, new McpTransportLimits(
            defaultPageSize: 2,
            maxPageSize: 3,
            maxCatalogItems: 4,
        ));
        app()->instance(McpToolCallHandler::class, new SyntheticToolCallHandler());

        Route::middleware([ValidateMcpHttpRequest::class, 'api', 'auth:api'])->group(function (): void {
            Mcp::web($this->mcpFixturePath(), GuardedProtocolServer::class)->name('tests.guarded-mcp');
        });
    }

    protected function guardedRawRequest(string $body, array $headers = []): TestResponse
    {
        return $this->call('POST', $this->mcpFixturePath(), server: array_replace([
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json, text/event-stream',
            'HTTP_MCP_PROTOCOL_VERSION' => '2026-07-28',
            'HTTP_MCP_METHOD' => 'ping',
        ], $headers), content: $body);
    }

    protected function guardedMessage(string $method = 'ping', array $params = [], int|string $id = 1): string
    {
        $params += ['_meta' => $this->mcpMeta()];

        return json_encode([
            'jsonrpc' => '2.0',
            'id' => $id,
            'method' => $method,
            'params' => (object) $params,
        ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    protected function guardedLegacyInitialize(string $version = '2025-11-25', array $headers = []): TestResponse
    {
        return $this->legacyMcpRequest('initialize', [
            'protocolVersion' => $version,
            'capabilities' => (object) [],
            'clientInfo' => ['name' => 'legacy-http-fixture', 'version' => '1'],
        ], $headers);
    }

    protected function guardedDispatchCount(): int
    {
        return app(McpToolCallHandler::class)->calls;
    }
}
