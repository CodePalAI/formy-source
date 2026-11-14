<?php

namespace Tests\Helpers;

use App\Http\Middleware\Mcp\AuthenticateMcp;
use App\Mcp\FormyMcpResource;
use App\Models\User;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Runtime\McpRuntimeRegistration;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use stdClass;

final class McpReadRuntime
{
    public static function configure(bool $cursor = true): void
    {
        McpOAuth::configure();
        Http::preventStrayRequests();
        config(['app.debug' => false, 'mcp.formy.enabled' => true]);
        app()->instance(McpTransportPolicy::class, new McpTransportPolicy(allowedOrigins: ['https://client.example.test']));
        app()->instance(McpTransportLimits::class, new McpTransportLimits());
        if ($cursor) {
            app()->instance(CursorCodec::class, new CursorCodec(str_repeat('c', 32), static fn (): int => now()->timestamp));
        }
        McpRuntimeRegistration::register(app());
        Route::match(['GET', 'HEAD', 'POST', 'DELETE'], '/mcp', FormyMcpResource::class)
            ->middleware(AuthenticateMcp::class)->name('mcp.resource');
        Route::getRoutes()->refreshNameLookups();
    }

    public static function token(User $user, array $selection, ?array $client = null): array
    {
        [, $browser] = McpOAuth::login($user);
        $scopes = ['mcp:use', ...$selection['account_grants']];
        foreach ($selection['workspaces'] as $workspace) {
            $scopes = [...$scopes, ...$workspace['grants']];
        }
        $client ??= McpOAuth::client();
        $tokens = McpOAuth::tokens($client, $browser, $selection, ['scope' => implode(' ', array_unique($scopes))]);

        return [...$tokens, 'client' => $client, 'browser' => $browser];
    }

    public static function managedToken(User $user, array $selection): array
    {
        return self::token($user, $selection, McpOAuth::managedClient());
    }

    public static function call(string $token, string $operation, ?stdClass $arguments = null, string $version = '2026-07-28'): TestResponse
    {
        return self::request($token, 'tools/call', [
            'name' => OperationRegistry::application()->get($operation)->plannedTool,
            'arguments' => $arguments ?? new stdClass(),
        ], $version);
    }

    public static function request(string $token, string $method = 'tools/list', array $params = [], string $version = '2026-07-28', array $headers = []): TestResponse
    {
        if ($version === '2026-07-28') {
            $params['_meta'] = (object) [
                'io.modelcontextprotocol/protocolVersion' => $version,
                'io.modelcontextprotocol/clientInfo' => (object) ['name' => 'Formy runtime qualification', 'version' => '1'],
                'io.modelcontextprotocol/clientCapabilities' => new stdClass(),
            ];
        }
        $message = json_encode(['jsonrpc' => '2.0', 'id' => 7, 'method' => $method, 'params' => (object) $params], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        $server = [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json, text/event-stream',
            'HTTP_AUTHORIZATION' => 'Bearer '.$token,
            'HTTP_MCP_PROTOCOL_VERSION' => $version,
        ];
        if ($version === '2026-07-28') {
            $server['HTTP_MCP_METHOD'] = $method;
            if ($method === 'tools/call') {
                $server['HTTP_MCP_NAME'] = $params['name'];
            }
        }

        return self::raw($message, array_replace($server, $headers));
    }

    public static function raw(string $message, array $headers): TestResponse
    {
        McpOAuth::resetAuth();
        test()->withHeader('Authorization', '');

        return test()->call('POST', '/mcp', server: $headers, content: $message);
    }
}
