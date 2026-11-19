<?php

use App\Http\Middleware\Mcp\AuthenticateMcp;
use App\Http\Middleware\Mcp\BootMcpResource;
use App\Providers\McpServiceProvider;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Runtime\McpResourceConfiguration;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Transport\McpToolCallHandler;
use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Route;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpReadRuntime;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

function installMcpResource(array $changes = []): void
{
    test()->withMiddleware(ThrottleRequests::class);
    McpOAuth::configureManaged();
    Http::preventStrayRequests();
    config([
        'mcp.formy.enabled' => true,
        'mcp.formy.runtime.cursor_key' => 'base64:'.base64_encode(str_repeat('q', 32)),
        'mcp.formy.transport.allowed_origins' => '["https://client.example.test"]',
        ...$changes,
    ]);
    (new McpServiceProvider(app()))->boot();
    Route::getRoutes()->refreshNameLookups();
}

it('keeps the real resource and domain registration disabled by default', function () {
    expect(config('mcp.formy.enabled'))->toBeFalse()
        ->and(Route::has('mcp.resource'))->toBeFalse()
        ->and(app()->bound(McpReadRegistry::class))->toBeFalse()
        ->and(app()->bound(McpToolCallHandler::class))->toBeFalse()
        ->and(app()->bound(CursorCodec::class))->toBeFalse();
});

it('installs shared canonical core registries without public exposure or database work', function () {
    DB::connection()->beforeExecuting(static function (): void {
        throw new LogicException('Canonical registry construction must not execute queries.');
    });
    foreach ([
        OperationRegistry::class, OperationSchemaRegistry::class,
        OperationAdapters::class, EffectExecutors::class,
        McpOperationPolicies::class, ApprovalPreviewContracts::class,
    ] as $class) {
        expect(app()->bound($class))->toBeTrue();
        $instance = app($class);
        expect($instance)->toBeInstanceOf($class)
            ->and(app($class))->toBe($instance);
    }
    expect(app(OperationAdapters::class)->has('submissions.export', 1))->toBeFalse()
        ->and(app()->bound(McpReadRegistry::class))->toBeFalse()
        ->and(app()->bound(McpToolCallHandler::class))->toBeFalse()
        ->and(Route::has('mcp.resource'))->toBeFalse();
});

it('preserves application and worker registry identity when an authenticated read boots', function () {
    installMcpResource();
    $core = [];
    foreach ([OperationRegistry::class, OperationSchemaRegistry::class, OperationAdapters::class, EffectExecutors::class] as $class) {
        expect(app()->bound($class))->toBeTrue();
        $core[$class] = app($class);
    }
    $token = McpReadRuntime::managedToken($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    McpReadRuntime::request($token['access_token'])->assertOk();
    foreach ($core as $class => $instance) {
        expect(app($class))->toBe($instance);
    }
});

it('registers the actual guarded route without resolving secrets or domain bindings before authentication', function () {
    installMcpResource(['mcp.formy.runtime.cursor_key' => null]);
    $route = Route::getRoutes()->getByName('mcp.resource');
    expect($route->methods())->toBe(['GET', 'HEAD', 'POST', 'DELETE'])
        ->and($route->gatherMiddleware())->toContain(AuthenticateMcp::class, BootMcpResource::class)
        ->and(app()->bound(McpReadRegistry::class))->toBeFalse();

    McpReadRuntime::request('invalid')->assertUnauthorized();
    expect(app()->bound(CursorCodec::class))->toBeFalse()
        ->and(app()->bound(McpReadRegistry::class))->toBeFalse();
});

it('uses the real provider route and live OAuth to execute the configured read runtime', function (string $version) {
    installMcpResource();
    $user = $this->createUser();
    $token = McpReadRuntime::managedToken($user, ['account_grants' => ['context.read'], 'workspaces' => []]);
    $response = McpReadRuntime::call($token['access_token'], 'context.current', version: $version);
    $response->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.data.user_id', $user->id);
    expect($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and(app()->bound(CursorCodec::class))->toBeTrue()
        ->and(app(McpReadRegistry::class)->all())->toHaveCount(12);

    $registry = app(McpReadRegistry::class);
    McpReadRuntime::request($token['access_token'])->assertOk()->assertJsonCount(1, 'result.tools');
    expect(app(McpReadRegistry::class))->toBe($registry);
})->with(['2026-07-28', '2025-11-25', '2025-06-18']);

it('never substitutes the application key for missing or malformed cursor secrets', function (mixed $secret) {
    installMcpResource(['mcp.formy.runtime.cursor_key' => $secret, 'app.debug' => true]);
    $token = McpReadRuntime::managedToken($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    McpReadRuntime::request($token['access_token'])
        ->assertStatus(500)->assertJsonPath('error.code', -32603)
        ->assertDontSee('synthetic-invalid-cursor-key', false)
        ->assertDontSee($token['access_token'], false);
    expect(app()->bound(CursorCodec::class))->toBeFalse()
        ->and(app()->bound(McpReadRegistry::class))->toBeFalse()
        ->and(app(McpOperationPolicies::class)->has('context.current'))->toBeFalse();
})->with([null, '', 'synthetic-invalid-cursor-key', 'base64:'.base64_encode(str_repeat('s', 31))]);

it('never silently repairs a partially removed canonical runtime registration', function () {
    installMcpResource();
    $token = McpReadRuntime::managedToken($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    McpReadRuntime::request($token['access_token'])->assertOk();
    app()->offsetUnset(McpToolCallHandler::class);
    McpReadRuntime::request($token['access_token'])->assertStatus(500)->assertJsonPath('error.code', -32603);
    expect(app()->bound(McpToolCallHandler::class))->toBeFalse();
});

it('rejects missing canonical application metadata instead of rebuilding worker authority', function (string $class) {
    installMcpResource();
    $token = McpReadRuntime::managedToken($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    app()->offsetUnset($class);

    McpReadRuntime::request($token['access_token'])->assertStatus(500)->assertJsonPath('error.code', -32603);
    expect(app()->bound($class))->toBeFalse()
        ->and(app()->bound(McpReadRegistry::class))->toBeFalse()
        ->and(app()->bound(CursorCodec::class))->toBeFalse();
})->with([OperationRegistry::class, OperationSchemaRegistry::class]);

it('retains missing-policy denial rather than re-registering authority on a later request', function () {
    installMcpResource();
    $token = McpReadRuntime::managedToken($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    McpReadRuntime::request($token['access_token'])->assertOk();
    app()->instance(McpOperationPolicies::class, new McpOperationPolicies());
    McpReadRuntime::request($token['access_token'])->assertOk()->assertJsonPath('result.tools', []);
});

it('applies finite principal rate limits after real authentication with safe retry headers', function () {
    installMcpResource(['mcp.formy.runtime.requests_per_connection_per_minute' => 1]);
    $token = McpReadRuntime::managedToken($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    McpReadRuntime::request($token['access_token'])->assertOk();
    $response = McpReadRuntime::request($token['access_token'])->assertStatus(429);
    expect($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and($response->headers->get('Retry-After'))->toMatch('/^[0-9]+$/D')
        ->and($response->getContent())->not->toContain($token['access_token'], $token['connection_id']);
});

it('limits invalid bearer attempts before performing domain boot', function () {
    installMcpResource(['mcp.formy.runtime.requests_per_ip_per_minute' => 1]);
    McpReadRuntime::request('invalid')->assertUnauthorized();
    McpReadRuntime::request('invalid')->assertStatus(429);
    expect(app()->bound(McpReadRegistry::class))->toBeFalse();
});

it('limits the same actor across separate connections without caching a credential in registration', function () {
    installMcpResource(['mcp.formy.runtime.requests_per_user_per_minute' => 1]);
    $user = $this->createUser();
    $selection = ['account_grants' => ['context.read'], 'workspaces' => []];
    $first = McpReadRuntime::managedToken($user, $selection);
    $second = McpReadRuntime::managedToken($user, $selection);
    $otherUser = $this->createUser();
    $third = McpReadRuntime::managedToken($otherUser, $selection);
    expect($first['connection_id'])->not->toBe($second['connection_id']);

    McpReadRuntime::call($first['access_token'], 'context.current')->assertOk()
        ->assertJsonPath('result.structuredContent.data.user_id', $user->id);
    McpReadRuntime::call($second['access_token'], 'context.current')->assertStatus(429);
    McpReadRuntime::call($third['access_token'], 'context.current')->assertOk()
        ->assertJsonPath('result.structuredContent.data.user_id', $otherUser->id)
        ->assertJsonPath('result.structuredContent.data.connection_id', $third['connection_id']);
});

it('uses the configured exact Origin list and never falls back to permissive global CORS', function () {
    installMcpResource();
    $headers = [
        'Origin' => 'https://client.example.test',
        'Access-Control-Request-Method' => 'POST',
        'Access-Control-Request-Headers' => 'authorization, content-type, mcp-protocol-version',
    ];
    $response = $this->call('OPTIONS', '/mcp', server: [
        'HTTP_ORIGIN' => $headers['Origin'],
        'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => $headers['Access-Control-Request-Method'],
        'HTTP_ACCESS_CONTROL_REQUEST_HEADERS' => $headers['Access-Control-Request-Headers'],
    ])->assertNoContent();
    expect($response->headers->get('Access-Control-Allow-Origin'))->toBe($headers['Origin'])
        ->and($response->headers->has('Access-Control-Allow-Credentials'))->toBeFalse();
    $this->call('OPTIONS', '/mcp', server: [
        'HTTP_ORIGIN' => 'https://untrusted.example.test',
        'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'POST',
    ])->assertForbidden();
});

it('keeps flag revocation effective on subsequent requests even after lazy boot', function () {
    installMcpResource();
    $token = McpReadRuntime::managedToken($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    McpReadRuntime::request($token['access_token'])->assertOk();
    config(['mcp.formy.enabled' => false]);
    McpReadRuntime::request($token['access_token'])->assertNotFound();
});

it('binds immutable limits and accepts only canonical explicitly configured origins', function () {
    $configuration = app(McpResourceConfiguration::class);
    expect($configuration->policy()->allowedOrigins)->toBe([])
        ->and(app(McpTransportLimits::class)->maxBodyBytes)->toBe(262144)
        ->and(app(McpRuntimeLimits::class)->maxSourceBytes)->toBe(262144)
        ->and(app(McpTransportPolicy::class))->toBe(app(McpTransportPolicy::class));
    config(['mcp.formy.transport.allowed_origins' => ['https://client.example.test']]);
    expect($configuration->policy()->allowsOrigin('https://client.example.test'))->toBeTrue();
});

it('rejects malformed origin configuration without treating JSON objects as empty lists', function (mixed $value) {
    config(['mcp.formy.transport.allowed_origins' => $value]);
    expect(fn () => app(McpResourceConfiguration::class)->policy())->toThrow(InvalidArgumentException::class);
})->with([
    null, '{}', 'null', 'not-json', '["https://client.example.test",null]', '["*"]',
    '["https://client.example.test/"]', '["https://client.example.test","https://client.example.test"]',
]);

it('rejects limits outside qualified ceilings instead of clamping or coercing them', function (string $path, mixed $value, string $method) {
    config(['mcp.formy.'.$path => $value]);
    expect(fn () => app(McpResourceConfiguration::class)->{$method}())->toThrow(InvalidArgumentException::class);
})->with([
    ['transport.limits.max_body_bytes', 262145, 'transportLimits'],
    ['transport.limits.max_json_depth', 129, 'transportLimits'],
    ['transport.limits.default_page_size', 0, 'transportLimits'],
    ['transport.limits.max_page_size', '50', 'transportLimits'],
    ['runtime.max_response_bytes', 262145, 'runtimeLimits'],
    ['runtime.max_source_bytes', 1023, 'runtimeLimits'],
    ['runtime.cursor_ttl_seconds', 901, 'runtimeLimits'],
    ['submissions.candidate_rows', 10001, 'submissionBudget'],
    ['submissions.source_bytes', 16777217, 'submissionBudget'],
    ['submissions.statement_milliseconds', 5001, 'submissionBudget'],
    ['submissions.groups', 0, 'submissionBudget'],
]);

it('rejects invalid rate limits and unsupported scope names', function () {
    $configuration = app(McpResourceConfiguration::class);
    config(['mcp.formy.runtime.requests_per_user_per_minute' => 0]);
    expect(fn () => $configuration->requestsPerMinute('user'))->toThrow(InvalidArgumentException::class);
    expect(fn () => $configuration->requestsPerMinute('unsupported'))->toThrow(InvalidArgumentException::class);
});
