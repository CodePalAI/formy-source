<?php

namespace Tests\TestHelpers;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Laravel\Mcp\Enums\MetaKey;
use Laravel\Mcp\Facades\Mcp;
use Laravel\Mcp\Transport\HeaderValue;
use Tests\Mcp\Fixtures\ProtocolServer;

trait McpProtocolRequests
{
    protected function mcpFixturePath(): string
    {
        return '/__tests/mcp';
    }

    protected function registerMcpFixture(): void
    {
        config(['app.debug' => false]);
        Http::preventStrayRequests();

        // Real JWT authentication, only on an ephemeral test route. Grouping
        // protects GET/DELETE too; Registrar::web() returns only its POST route.
        Route::middleware(['api', 'auth:api'])->group(function (): void {
            Mcp::web($this->mcpFixturePath(), ProtocolServer::class)->name('tests.mcp');
        });
    }

    protected function mcpMeta(string $version = '2026-07-28'): array
    {
        return [
            MetaKey::PROTOCOL_VERSION->value => $version,
            MetaKey::CLIENT_CAPABILITIES->value => (object) [],
            MetaKey::CLIENT_INFO->value => ['name' => 'formy-contract-tests', 'version' => '1'],
        ];
    }

    protected function mcpRequest(
        string $method,
        array $params = [],
        array $headers = [],
        int|string $id = 1
    ): TestResponse {
        $params += ['_meta' => $this->mcpMeta()];
        $defaultHeaders = [
            'Accept' => 'application/json, text/event-stream',
            'MCP-Protocol-Version' => $params['_meta'][MetaKey::PROTOCOL_VERSION->value] ?? '2026-07-28',
            'Mcp-Method' => $method,
        ];
        $name = match ($method) {
            'tools/call', 'prompts/get' => $params['name'] ?? null,
            'resources/read' => $params['uri'] ?? null,
            default => null,
        };

        if (is_string($name)) {
            $defaultHeaders['Mcp-Name'] = (string) new HeaderValue($name);
        }

        return $this->postJson($this->mcpFixturePath(), [
            'jsonrpc' => '2.0',
            'id' => $id,
            'method' => $method,
            'params' => $params,
        ], array_replace($defaultHeaders, $headers));
    }

    protected function legacyMcpRequest(string $method, array $params = [], array $headers = []): TestResponse
    {
        return $this->postJson($this->mcpFixturePath(), [
            'jsonrpc' => '2.0',
            'id' => 1,
            'method' => $method,
            'params' => (object) $params,
        ], array_replace(['Accept' => 'application/json, text/event-stream'], $headers));
    }

    protected function mcpStreamMessages(TestResponse $response): array
    {
        $messages = [];

        foreach (explode("\n\n", trim($response->streamedContent())) as $event) {
            expect($event)->toStartWith('data: ');
            $messages[] = json_decode(substr($event, 6), true, flags: JSON_THROW_ON_ERROR);
        }

        return $messages;
    }
}
