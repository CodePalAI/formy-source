<?php

use App\Http\Middleware\Mcp\ValidateMcpHttpRequest;
use App\Service\Mcp\Transport\McpRequestContext;
use App\Service\Mcp\Transport\McpRequestValidator;
use App\Service\Mcp\Transport\McpToolCallHandler;
use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Route;
use Laravel\Mcp\Enums\MetaKey;
use Tests\Mcp\Fixtures\ConditionalTool;
use Tests\Mcp\Fixtures\NamedCatalogTool;
use Tests\TestHelpers\GuardedMcpRequests;
use Tymon\JWTAuth\Facades\JWTAuth;

uses(GuardedMcpRequests::class);

beforeEach(function () {
    $this->registerGuardedMcpFixture();
});

it('requires the real fixture guard and keeps credentialless responses non-cacheable', function () {
    $this->mcpRequest('ping')
        ->assertUnauthorized()
        ->assertHeader('Cache-Control', 'max-age=0, no-store, private');
    expect($this->guardedDispatchCount())->toBe(0);
});

it('uses a real login-issued JWT without retaining authority on a later credentialless request', function () {
    $user = $this->createUser();
    $token = $this->postJson('/login', ['email' => $user->email, 'password' => 'Abcd@1234'])
        ->assertSuccessful()->json('token');
    auth('api')->forgetUser();
    auth('api')->unsetToken();
    auth()->forgetGuards();
    JWTAuth::unsetToken();
    $this->withToken($token);
    $this->mcpRequest('ping')->assertOk();

    auth('api')->forgetUser();
    auth('api')->unsetToken();
    auth()->forgetGuards();
    JWTAuth::unsetToken();
    $this->withoutToken();
    $this->mcpRequest('ping')->assertUnauthorized()->assertHeader('Cache-Control', 'max-age=0, no-store, private');
});

it('truthfully discovers both enabled eras and only the implemented tools capability', function () {
    $this->actingAsUser();
    $response = $this->mcpRequest('server/discover')
        ->assertOk()
        ->assertJsonPath('result.supportedVersions', ['2026-07-28', '2025-11-25', '2025-06-18'])
        ->assertJsonPath('result.capabilities', ['tools' => ['listChanged' => false]])
        ->assertJsonPath('result.resultType', 'complete')
        ->assertJsonPath('result.cacheScope', 'private')
        ->assertJsonPath('result.ttlMs', 0)
        ->assertHeader('Cache-Control', 'max-age=0, no-store, private')
        ->assertHeader('Pragma', 'no-cache')
        ->assertHeader('Expires', '0')
        ->assertHeaderMissing('Mcp-Session-Id');

    expect($response->json('result._meta')[MetaKey::SERVER_INFO->value]['name'])
        ->toBe('Formy guarded transport fixture');
});

it('reports supported versions and permits retry rather than downgrading an unknown modern header', function () {
    $this->actingAsUser();
    $this->mcpRequest('ping', ['_meta' => $this->mcpMeta('2099-01-01')])
        ->assertStatus(400)->assertJsonPath('error.code', -32022)
        ->assertJsonPath('error.data.supported', ['2026-07-28', '2025-11-25', '2025-06-18'])
        ->assertHeader('Cache-Control', 'max-age=0, no-store, private');
    $this->mcpRequest('ping')->assertOk();
});

it('requires the explicit operation contract adapter and does not fall back to raw SDK dispatch', function () {
    $this->actingAsUser();
    app()->offsetUnset(McpToolCallHandler::class);

    $this->mcpRequest('tools/call', ['name' => 'fixture_echo', 'arguments' => ['message' => 'not-executed']])
        ->assertStatus(500)
        ->assertJsonPath('error.code', -32603)
        ->assertJsonMissingPath('result')
        ->assertHeader('Cache-Control', 'max-age=0, no-store, private');
});

it('refuses to instantiate the guarded server without a validated request context', function () {
    $this->actingAsUser();
    $this->withoutMiddleware(ValidateMcpHttpRequest::class);

    $this->mcpRequest('ping')->assertStatus(500);
    expect($this->guardedDispatchCount())->toBe(0);
});

it('isolates validated transport context to the current request', function () {
    $this->actingAsUser();
    $this->mcpRequest('ping', id: 'first-request')->assertOk();
    $first = McpRequestContext::fromRequest(request());
    $this->mcpRequest('ping', id: 'second-request')->assertOk();
    $second = McpRequestContext::fromRequest(request());

    expect($first->id)->toBe('first-request')
        ->and($second->id)->toBe('second-request')
        ->and($second)->not->toBe($first);
});

it('keeps stateless legacy initialization and follow-up responses free of modern-only fields', function (string $version) {
    $this->actingAsUser();
    $this->guardedLegacyInitialize($version)
        ->assertOk()
        ->assertJsonPath('result.protocolVersion', $version)
        ->assertJsonPath('result.capabilities', ['tools' => ['listChanged' => false]])
        ->assertJsonMissingPath('result.resultType')
        ->assertJsonMissingPath('result.ttlMs')
        ->assertJsonMissingPath('result._meta')
        ->assertHeaderMissing('Mcp-Session-Id');

    $this->postJson($this->mcpFixturePath(), [
        'jsonrpc' => '2.0', 'method' => 'notifications/initialized',
    ], ['Accept' => 'application/json, text/event-stream', 'MCP-Protocol-Version' => $version])
        ->assertStatus(202)->assertContent('')
        ->assertHeader('Cache-Control', 'max-age=0, no-store, private');

    $this->legacyMcpRequest('tools/list', headers: ['MCP-Protocol-Version' => $version])
        ->assertOk()->assertJsonPath('result.tools.0.name', 'fixture_echo')
        ->assertJsonMissingPath('result.resultType')->assertJsonMissingPath('result.ttlMs');
    $this->legacyMcpRequest('tools/call', [
        'name' => 'fixture_echo', 'arguments' => ['message' => 'legacy'],
    ], ['MCP-Protocol-Version' => $version])
        ->assertOk()->assertJsonPath('result.structuredContent.echo', 'legacy')
        ->assertJsonMissingPath('result.resultType');
})->with(['2025-11-25', '2025-06-18']);

it('preserves explicitly versioned stateless legacy calls without manufacturing a session', function () {
    $this->actingAsUser();
    $this->legacyMcpRequest('tools/call', [
        'name' => 'fixture_echo', 'arguments' => ['message' => 'no-session'],
        '_meta' => ['progressToken' => 'legacy-progress'],
    ], ['MCP-Protocol-Version' => '2025-06-18', 'Mcp-Session-Id' => 'not-an-authority'])
        ->assertOk()->assertHeaderMissing('Mcp-Session-Id')
        ->assertJsonPath('result.structuredContent.echo', 'no-session');
});

it('offers the configured legacy preference during a headerless initialization negotiation', function () {
    $this->actingAsUser();
    app()->instance(McpTransportPolicy::class, new McpTransportPolicy(legacyVersions: ['2025-06-18']));

    $this->guardedLegacyInitialize('2024-11-05')->assertOk()->assertJsonPath('result.protocolVersion', '2025-06-18');
    $this->mcpRequest('server/discover')->assertOk()->assertJsonPath('result.supportedVersions', ['2026-07-28', '2025-06-18']);
    $this->legacyMcpRequest('ping', headers: ['MCP-Protocol-Version' => '2025-11-25'])
        ->assertStatus(400)->assertJsonPath('error.code', -32022);
});

it('requires a version header on post-initialization legacy traffic', function () {
    $this->actingAsUser();
    $this->guardedLegacyInitialize()->assertOk();
    $this->legacyMcpRequest('ping')->assertStatus(400)->assertJsonPath('error.code', -32020);
});

it('supports modern-only or legacy-only policies without advertising disabled revisions', function () {
    $this->actingAsUser();
    app()->instance(McpTransportPolicy::class, new McpTransportPolicy(legacyVersions: []));
    $this->mcpRequest('server/discover')->assertOk()->assertJsonPath('result.supportedVersions', ['2026-07-28']);
    $this->guardedLegacyInitialize()->assertStatus(404)->assertJsonPath('error.code', -32601);

    app()->instance(McpTransportPolicy::class, new McpTransportPolicy(modernVersions: []));
    $this->mcpRequest('server/discover')->assertStatus(400)->assertJsonPath('error.code', -32022)
        ->assertJsonPath('error.data.supported', ['2025-11-25', '2025-06-18']);
    $this->guardedLegacyInitialize()->assertOk();
});

it('does not mix initialization and modern metadata or expose legacy discovery', function () {
    $this->actingAsUser();
    $this->mcpRequest('initialize')->assertStatus(404)->assertJsonPath('error.code', -32601);
    $this->legacyMcpRequest('server/discover', headers: ['MCP-Protocol-Version' => '2025-11-25'])
        ->assertStatus(404)->assertJsonPath('error.code', -32601);
});

it('streams bounded fixture notifications and final output with no-store under either era', function (string $version) {
    $this->actingAsUser();
    $response = $version === '2026-07-28'
        ? $this->mcpRequest('tools/call', [
            'name' => 'fixture_stream', '_meta' => [...$this->mcpMeta(), 'progressToken' => 'guarded-progress'],
        ])
        : $this->legacyMcpRequest('tools/call', [
            'name' => 'fixture_stream', '_meta' => ['progressToken' => 'guarded-progress'],
        ], ['MCP-Protocol-Version' => $version]);
    $response->assertOk()->assertStreamed()
        ->assertHeader('Content-Type', 'text/event-stream; charset=utf-8')
        ->assertHeader('Cache-Control', 'max-age=0, no-store, private')
        ->assertHeader('X-Accel-Buffering', 'no')
        ->assertHeaderMissing('Mcp-Session-Id');
    $messages = $this->mcpStreamMessages($response);

    expect($messages)->toHaveCount(2)
        ->and($messages[0]['method'])->toBe('notifications/progress')
        ->and($messages[0]['params']['progressToken'])->toBe('guarded-progress')
        ->and($messages[1]['result']['structuredContent'])->toBe(['complete' => true]);
    if ($version === '2026-07-28') {
        expect($messages[1]['result']['resultType'])->toBe('complete');
    } else {
        expect($messages[1]['result'])->not->toHaveKey('resultType');
    }
})->with(['2026-07-28', '2025-11-25', '2025-06-18']);

it('keeps optional unqualified methods off the guarded surface', function (string $method) {
    $this->actingAsUser();
    $this->mcpRequest($method)->assertStatus(404)->assertJsonPath('error.code', -32601);
    expect($this->guardedDispatchCount())->toBe(0);
})->with(['subscriptions/listen', 'tasks/get', 'sampling/createMessage', 'resources/list', 'prompts/list', 'tools/search']);

it('rejects unimplemented cancellation rather than acknowledging a cancellation guarantee', function () {
    $this->actingAsUser();
    $this->postJson($this->mcpFixturePath(), [
        'jsonrpc' => '2.0', 'method' => 'notifications/cancelled',
        'params' => ['requestId' => 'synthetic-request'],
    ], ['Accept' => 'application/json, text/event-stream', 'MCP-Protocol-Version' => '2025-11-25'])
        ->assertStatus(400)->assertJsonPath('error.code', -32601);
});

it('returns non-cacheable method rejection without creating GET or DELETE streams', function (string $method) {
    $this->actingAsUser();
    $this->json($method, $this->mcpFixturePath())
        ->assertStatus(405)->assertHeader('Allow', 'POST')
        ->assertHeader('Cache-Control', 'max-age=0, no-store, private');
})->with(['GET', 'HEAD', 'DELETE']);

it('paginates only the eligible catalogue with positive progressing cursors and current caller checks', function () {
    $this->actingAsUser($this->createUser(['email' => ConditionalTool::ALLOWED_EMAIL]));
    $first = $this->mcpRequest('tools/list')->assertOk()->assertJsonCount(2, 'result.tools');
    $cursor = $first->json('result.nextCursor');
    $second = $this->mcpRequest('tools/list', ['cursor' => $cursor])
        ->assertOk()->assertJsonCount(2, 'result.tools')
        ->assertJsonPath('result.tools.0.name', 'fixture_conditional')->assertJsonMissingPath('result.nextCursor');
    expect(array_column([...$first->json('result.tools'), ...$second->json('result.tools')], 'name'))
        ->toBe(['fixture_echo', 'fixture_stream', 'fixture_conditional', 'fixture_error']);

    $this->actingAsGuest();
    $this->actingAsUser();
    $this->mcpRequest('tools/list', ['cursor' => $cursor])->assertOk()->assertJsonCount(1, 'result.tools')
        ->assertJsonPath('result.tools.0.name', 'fixture_error');
    $this->mcpRequest('tools/call', ['name' => 'fixture_conditional'])->assertStatus(400)->assertJsonPath('error.code', -32602);
});

it('accepts the maximum page size and rejects a stale end-of-catalogue cursor', function () {
    $this->actingAsUser();
    $this->mcpRequest('tools/list', ['per_page' => 3])->assertOk()->assertJsonCount(3, 'result.tools');
    $this->mcpRequest('tools/list', ['cursor' => base64_encode('{"offset":3}')])
        ->assertStatus(400)->assertJsonPath('error.code', -32602);
});

it('fails explicitly if the registered catalogue exceeds its finite configured item limit', function () {
    $this->actingAsUser();
    app()->instance(McpTransportLimits::class, new McpTransportLimits(defaultPageSize: 1, maxPageSize: 2, maxCatalogItems: 2));

    $this->mcpRequest('tools/list')->assertStatus(500)->assertJsonPath('error.code', -32603)->assertJsonMissingPath('result');
});

it('qualifies the actual default catalogue and page ceilings, not only a smaller proxy limit', function () {
    $this->actingAsUser();
    $limits = new McpTransportLimits();
    app()->instance(McpTransportLimits::class, $limits);
    $tools = array_map(fn (int $index) => new NamedCatalogTool("fixture_{$index}"), range(0, $limits->maxCatalogItems - 1));
    app()->instance('mcp.fixture.catalogue', $tools);

    $this->mcpRequest('tools/list')->assertOk()->assertJsonCount(15, 'result.tools')
        ->assertJsonPath('result.nextCursor', base64_encode('{"offset":15}'));
    $this->mcpRequest('tools/list', ['cursor' => base64_encode('{"offset":950}'), 'per_page' => 50])
        ->assertOk()->assertJsonCount(50, 'result.tools')
        ->assertJsonPath('result.tools.49.name', 'fixture_999')->assertJsonMissingPath('result.nextCursor');
    $this->mcpRequest('tools/list', ['per_page' => 51])->assertStatus(400)->assertJsonPath('error.code', -32602);
    $this->mcpRequest('tools/list', ['cursor' => base64_encode('{"offset":1000}')])
        ->assertStatus(400)->assertJsonPath('error.code', -32602);

    app()->instance('mcp.fixture.catalogue', [...$tools, new NamedCatalogTool('fixture_1000')]);
    $this->mcpRequest('tools/list')->assertStatus(500)->assertJsonPath('error.code', -32603);
});

it('overrides SDK cache hints so an authenticated catalogue cannot opt into shared or positive-TTL caching', function () {
    $this->actingAsUser();
    $this->mcpRequest('tools/list')->assertOk()
        ->assertJsonPath('result.cacheScope', 'private')->assertJsonPath('result.ttlMs', 0)
        ->assertHeader('Cache-Control', 'max-age=0, no-store, private');
});

it('preserves SDK schema and annotation publication without claiming it validates canonical operations', function () {
    $this->actingAsUser();
    $this->mcpRequest('tools/list')->assertOk()
        ->assertJsonPath('result.tools.0.inputSchema.type', 'object')
        ->assertJsonPath('result.tools.0.inputSchema.properties.message.maxLength', 80)
        ->assertJsonPath('result.tools.0.outputSchema.type', 'object')
        ->assertJsonPath('result.tools.0.annotations.readOnlyHint', true)
        ->assertJsonPath('result.tools.0.annotations.destructiveHint', false);
    $this->mcpRequest('tools/call', ['name' => 'fixture_echo', 'arguments' => ['message' => str_repeat('x', 81)]])
        ->assertOk()->assertJsonPath('result.isError', true);
});

it('retains no-store on expected tool denials and redacted unexpected SDK errors', function () {
    $this->actingAsUser();
    $this->mcpRequest('tools/call', ['name' => 'fixture_error', 'arguments' => ['mode' => 'error']])
        ->assertOk()->assertJsonPath('result.isError', true)
        ->assertHeader('Cache-Control', 'max-age=0, no-store, private');
    $this->mcpRequest('tools/call', ['name' => 'fixture_error', 'arguments' => ['mode' => 'exception']])
        ->assertOk()->assertJsonPath('result.isError', true)
        ->assertJsonPath('result.content.0.text', 'An internal server error occurred.')
        ->assertDontSee('synthetic-sensitive-exception-detail')
        ->assertHeader('Cache-Control', 'max-age=0, no-store, private');
});

it('applies no-store after a downstream Laravel authorization exception', function () {
    $this->actingAsUser();
    Gate::define('mcp-fixture-denied', fn () => false);
    Route::post('/__tests/mcp-denied', fn () => response()->noContent())
        ->middleware([ValidateMcpHttpRequest::class, 'api', 'auth:api', 'can:mcp-fixture-denied']);

    $this->postJson('/__tests/mcp-denied', (array) json_decode($this->guardedMessage(), flags: JSON_THROW_ON_ERROR), [
        'Accept' => 'application/json, text/event-stream',
        'MCP-Protocol-Version' => '2026-07-28', 'Mcp-Method' => 'ping',
    ])->assertForbidden()->assertHeader('Cache-Control', 'max-age=0, no-store, private');
});

it('does not retain stream progress or an SDK request binding on the next JSON response', function () {
    $this->actingAsUser();
    $response = $this->mcpRequest('tools/call', [
        'name' => 'fixture_stream', '_meta' => [...$this->mcpMeta(), 'progressToken' => 'old-progress'],
    ]);
    $this->mcpStreamMessages($response);
    expect(app()->bound('mcp.request'))->toBeFalse();

    $this->mcpRequest('ping', id: 'after-stream')->assertOk()->assertHeader('Content-Type', 'application/json')
        ->assertJsonPath('id', 'after-stream')->assertDontSee('old-progress');
    expect(app()->bound('mcp.request'))->toBeFalse();
});

it('does not create a production MCP endpoint even when its reserved flag is changed', function () {
    config(['mcp.formy.enabled' => true]);
    $this->postJson('/mcp')->assertNotFound();
    $this->postJson('/api/mcp')->assertNotFound();
    $this->postJson('/__tests/mcp')->assertNotFound();
});

it('exposes original object and list shapes to canonical schemas despite global and SDK decoding', function () {
    $this->actingAsUser();
    $this->mcpRequest('tools/call', [
        'name' => 'fixture_echo',
        'arguments' => [
            'message' => '  kept  ',
            'emptyText' => '',
            'explicitNull' => null,
            'nested' => (object) ['object' => (object) [], 'list' => []],
            'sequence' => [(object) [], [], null],
        ],
    ])->assertOk()->assertJsonPath('result.structuredContent.echo', '  kept  ');
    $validator = app(McpRequestValidator::class);
    $arguments = $validator->toolArguments(request());

    expect($arguments)->toBeInstanceOf(stdClass::class)
        ->and($arguments->message)->toBe('  kept  ')
        ->and($arguments->emptyText)->toBe('')
        ->and($arguments->explicitNull)->toBeNull()
        ->and(property_exists($arguments, 'explicitNull'))->toBeTrue()
        ->and(property_exists($arguments, 'missing'))->toBeFalse()
        ->and($arguments->nested)->toBeInstanceOf(stdClass::class)
        ->and($arguments->nested->object)->toBeInstanceOf(stdClass::class)
        ->and($arguments->nested->list)->toBe([])
        ->and($arguments->sequence[0])->toBeInstanceOf(stdClass::class)
        ->and($arguments->sequence[1])->toBe([])
        ->and($arguments->sequence[2])->toBeNull()
        ->and(request()->input('params.arguments.emptyText'))->toBeNull();

    $arguments->nested->object->changed = true;
    expect(property_exists($validator->toolArguments(request())->nested->object, 'changed'))->toBeFalse();
});

it('maps omitted root tool arguments to an empty object without inventing any argument values', function () {
    $this->actingAsUser();
    $this->mcpRequest('tools/call', ['name' => 'fixture_echo'])->assertOk()->assertJsonPath('result.isError', true);
    $arguments = app(McpRequestValidator::class)->toolArguments(request());

    expect($arguments)->toBeInstanceOf(stdClass::class)->and(get_object_vars($arguments))->toBe([]);
});

it('does not expose a canonical tool input accessor for non-tool requests', function () {
    $this->actingAsUser();
    $this->mcpRequest('ping')->assertOk();
    expect(fn () => app(McpRequestValidator::class)->toolArguments(request()))
        ->toThrow(LogicException::class, 'validated tools/call');
});

it('binds canonical input extraction to the same raw bytes as preflight', function () {
    $this->actingAsUser();
    $this->mcpRequest('tools/call', ['name' => 'fixture_echo', 'arguments' => ['message' => 'original']])->assertOk();
    $changed = Request::create('/__tests/mcp-guarded', 'POST', content: request()->getContent() . ' ');
    $changed->attributes->set(McpRequestContext::ATTRIBUTE, McpRequestContext::fromRequest(request()));

    expect(fn () => app(McpRequestValidator::class)->toolArguments($changed))
        ->toThrow(LogicException::class, 'unchanged, validated tools/call');
});
