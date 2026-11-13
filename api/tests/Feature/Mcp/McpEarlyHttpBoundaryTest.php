<?php

use App\Http\Kernel;
use App\Http\Middleware\ConvertEmptyStringsToNull;
use App\Http\Middleware\Mcp\McpEarlyHttpBoundary;
use App\Http\Middleware\TrimStrings;
use App\Service\Mcp\Http\McpRequestScope;
use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Illuminate\Foundation\Http\Middleware\ValidatePostSize;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Laravel\Mcp\Facades\Mcp;
use Tests\Mcp\Fixtures\GuardedProtocolServer;
use Tests\TestHelpers\GuardedMcpRequests;

uses(GuardedMcpRequests::class);

beforeEach(function () {
    $this->registerGuardedMcpFixture();
    config(['mcp.formy.enabled' => true]);
    Route::middleware(['api', 'auth:api'])->group(function () {
        Mcp::web('/mcp', GuardedProtocolServer::class)->name(McpRequestScope::RESOURCE_ROUTE);
    });
    Route::getRoutes()->refreshNameLookups();
});

function earlyMcpPost(string $body, array $headers = []): TestResponse
{
    return test()->call('POST', '/mcp', server: array_replace([
        'CONTENT_TYPE' => 'application/json',
        'HTTP_ACCEPT' => 'application/json, text/event-stream',
        'HTTP_MCP_PROTOCOL_VERSION' => '2026-07-28',
        'HTTP_MCP_METHOD' => 'ping',
    ], $headers), content: $body);
}

it('runs before size validation and global JSON normalization', function () {
    $stack = (new ReflectionProperty(Kernel::class, 'middleware'))->getValue(app(Kernel::class));
    $early = array_search(McpEarlyHttpBoundary::class, $stack, true);

    expect($early)->not->toBeFalse();
    foreach ([
        ValidatePostSize::class,
        TrimStrings::class,
        ConvertEmptyStringsToNull::class,
    ] as $class) {
        $later = array_search($class, $stack, true);
        expect($later)->not->toBeFalse()
            ->and($early)->toBeLessThan($later);
    }
});

it('does not expose a registered test resource while the feature is disabled', function () {
    $this->actingAsUser();
    config(['mcp.formy.enabled' => false]);

    earlyMcpPost($this->guardedMessage())->assertNotFound();
    expect($this->guardedDispatchCount())->toBe(0);
});

it('allows a guarded modern request without leaking permissive global CORS', function () {
    $this->actingAsUser();
    config(['app.dev_cors' => true]);

    $response = earlyMcpPost($this->guardedMessage(id: 9), ['HTTP_ORIGIN' => 'https://client.example.test']);

    $response->assertOk()->assertJsonPath('id', 9)
        ->assertHeader('Access-Control-Allow-Origin', 'https://client.example.test')
        ->assertHeaderMissing('Access-Control-Allow-Credentials')
        ->assertHeader('Pragma', 'no-cache');
    expect($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and($response->headers->get('Vary'))->toContain('Origin');
});

it('does not add wildcard CORS to a server-to-server request', function () {
    $this->actingAsUser();

    earlyMcpPost($this->guardedMessage())
        ->assertOk()
        ->assertHeaderMissing('Access-Control-Allow-Origin')
        ->assertHeaderMissing('Access-Control-Allow-Credentials');
});

it('returns a safe 400 before ValidatePostSize handles a malformed length', function () {
    $response = earlyMcpPost($this->guardedMessage(), ['CONTENT_LENGTH' => 'private']);

    $response->assertBadRequest()
        ->assertDontSee('private', false)
        ->assertHeader('Pragma', 'no-cache');
    expect($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and($this->guardedDispatchCount())->toBe(0);
});

it('enforces the configured resource byte and depth bounds before dispatch', function (string $kind) {
    app()->instance(McpTransportLimits::class, new McpTransportLimits(maxBodyBytes: 512, maxJsonDepth: 8));
    $body = $kind === 'bytes'
        ? str_repeat('x', 513)
        : str_repeat('{"nested":', 10).'null'.str_repeat('}', 10);

    earlyMcpPost($body)->assertStatus($kind === 'bytes' ? 413 : 400);
    expect($this->guardedDispatchCount())->toBe(0);
})->with(['bytes', 'depth']);

it('preserves the protocol parse error rather than replacing it with a generic early error', function () {
    earlyMcpPost('{"jsonrpc":')->assertBadRequest()->assertJsonPath('error.code', -32700);
    expect($this->guardedDispatchCount())->toBe(0);
});

it('does not silently accept a resource body limit above the ingress ceiling', function () {
    app()->instance(McpTransportLimits::class, new McpTransportLimits(maxBodyBytes: 262145));

    earlyMcpPost($this->guardedMessage())->assertStatus(500)->assertJsonPath('error.code', -32603);
    expect($this->guardedDispatchCount())->toBe(0);
});

it('serves only an exact allowed resource preflight without credentials', function () {
    $response = $this->call('OPTIONS', '/mcp', server: [
        'HTTP_ORIGIN' => 'https://client.example.test',
        'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'POST',
        'HTTP_ACCESS_CONTROL_REQUEST_HEADERS' => 'authorization, content-type, mcp-protocol-version, mcp-method, mcp-name',
    ]);

    $response->assertNoContent()
        ->assertHeader('Access-Control-Allow-Origin', 'https://client.example.test')
        ->assertHeader('Access-Control-Allow-Methods', 'POST')
        ->assertHeaderMissing('Access-Control-Allow-Credentials');
    expect($response->headers->get('Cache-Control'))->toContain('no-store');
});

it('accepts absent CGI length through the actual global Kernel preflight boundary', function (?string $length) {
    $response = $this->call('OPTIONS', '/mcp', server: [
        'CONTENT_LENGTH' => $length,
        'HTTP_ORIGIN' => 'https://client.example.test',
        'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'POST',
        'HTTP_ACCESS_CONTROL_REQUEST_HEADERS' => 'authorization, content-type',
    ]);

    $response->assertNoContent()
        ->assertHeader('Access-Control-Allow-Origin', 'https://client.example.test')
        ->assertHeader('Access-Control-Allow-Methods', 'POST')
        ->assertHeaderMissing('Access-Control-Allow-Credentials');
    expect($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and($this->guardedDispatchCount())->toBe(0);
})->with([null, '']);

it('still rejects explicit empty HTTP length independently of empty CGI metadata', function (string $length) {
    $response = $this->call('OPTIONS', '/mcp', server: [
        'CONTENT_LENGTH' => '',
        'HTTP_CONTENT_LENGTH' => $length,
        'HTTP_ORIGIN' => 'https://client.example.test',
        'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'POST',
    ]);

    $response->assertBadRequest()->assertHeaderMissing('Access-Control-Allow-Origin');
    expect($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and($this->guardedDispatchCount())->toBe(0);
})->with(['', ' ']);

it('does not bypass real control-plane body bounds when CGI length is absent', function (?string $length) {
    config(['mcp.formy.oauth.request_bytes' => 32]);

    $response = $this->call('POST', '/mcp/oauth/register', server: [
        'CONTENT_LENGTH' => $length, 'CONTENT_TYPE' => 'application/json',
    ], content: '{"name":"'.str_repeat('x', 40).'"}');

    $response->assertStatus(413)
        ->assertJsonPath('error', 'invalid_request')
        ->assertHeader('Pragma', 'no-cache');
    expect($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and($this->guardedDispatchCount())->toBe(0);
})->with([null, '']);

it('rejects unsupported resource preflights rather than using wildcard global CORS', function (array $changes, int $status) {
    $response = $this->call('OPTIONS', '/mcp', server: array_replace([
        'HTTP_ORIGIN' => 'https://client.example.test',
        'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'POST',
        'HTTP_ACCESS_CONTROL_REQUEST_HEADERS' => 'authorization',
    ], $changes));

    $response->assertStatus($status)->assertHeaderMissing('Access-Control-Allow-Origin');
})->with([
    [['HTTP_ORIGIN' => 'https://untrusted.example'], 403],
    [['HTTP_ORIGIN' => 'null'], 403],
    [['HTTP_ORIGIN' => null], 400],
    [['HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'DELETE'], 400],
    [['HTTP_ACCESS_CONTROL_REQUEST_HEADERS' => 'authorization, x-http-method-override'], 403],
]);

it('rejects an HTTP method override on a resource request', function () {
    earlyMcpPost($this->guardedMessage(), ['HTTP_X_HTTP_METHOD_OVERRIDE' => 'DELETE'])->assertBadRequest();
    expect($this->guardedDispatchCount())->toBe(0);
});

it('applies fresh Origin policy rather than retaining an earlier allowed decision', function () {
    $this->actingAsUser();
    earlyMcpPost($this->guardedMessage(), ['HTTP_ORIGIN' => 'https://client.example.test'])->assertOk();
    app()->instance(McpTransportPolicy::class, new McpTransportPolicy);

    earlyMcpPost($this->guardedMessage(), ['HTTP_ORIGIN' => 'https://client.example.test'])
        ->assertForbidden()
        ->assertHeaderMissing('Access-Control-Allow-Origin');
});

it('preserves exact control-plane strings instead of normalizing credentials or consent', function () {
    $this->actingAsUser();
    Route::post('/mcp/consent-requests/__tests/echo', fn (Request $request) => response()->json($request->all()))
        ->middleware(['api', 'auth:api']);

    $response = $this->postJson('/mcp/consent-requests/__tests/echo', [
        'handoff' => '  exact  ',
        'decision_token' => '',
        'state' => null,
    ]);

    $response->assertOk()
        ->assertJsonPath('handoff', '  exact  ')
        ->assertJsonPath('decision_token', '')
        ->assertJsonPath('state', null)
        ->assertHeader('Pragma', 'no-cache');
});

it('preserves form-encoded OAuth values across the actual global middleware', function () {
    $this->actingAsUser();
    Route::post('/mcp/oauth/__tests/echo', fn (Request $request) => response()->json($request->all()))
        ->middleware(['api', 'auth:api']);

    $this->post('/mcp/oauth/__tests/echo', ['code_verifier' => '  exact  ', 'state' => ''])
        ->assertOk()
        ->assertJsonPath('code_verifier', '  exact  ')
        ->assertJsonPath('state', '');
});

it('keeps ordinary API string normalization unchanged', function () {
    Route::post('/__tests/ordinary-normalization', fn (Request $request) => response()->json($request->all()));

    $this->postJson('/__tests/ordinary-normalization', ['value' => '  ordinary  ', 'empty' => ''])
        ->assertOk()
        ->assertJsonPath('value', 'ordinary')
        ->assertJsonPath('empty', null);
});

it('bounds raw control-plane JSON and query strings without parsing them as JSON-RPC', function (string $kind) {
    config(['mcp.formy.oauth.request_bytes' => 32]);
    $response = $kind === 'body'
        ? $this->call('POST', '/mcp/oauth/register', server: ['CONTENT_TYPE' => 'application/json'], content: '{"name":"'.str_repeat('x', 40).'"}')
        : $this->getJson('/mcp/oauth/authorize?state='.str_repeat('x', 33));

    $response->assertStatus(413)
        ->assertJsonPath('error', 'invalid_request')
        ->assertJsonMissingPath('jsonrpc')
        ->assertHeader('Pragma', 'no-cache');
})->with(['body', 'query']);

it('does not silently accept invalid control-plane limits', function (mixed $limit) {
    config(['mcp.formy.oauth.request_bytes' => $limit]);

    $this->postJson('/mcp/oauth/register', ['private' => 'private'])
        ->assertStatus(500)
        ->assertJsonPath('error', 'server_error')
        ->assertDontSee('private', false);
})->with([0, '32768', 65537]);
