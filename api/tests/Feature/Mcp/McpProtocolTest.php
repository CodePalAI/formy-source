<?php

use Laravel\Mcp\Enums\MetaKey;
use Tests\Mcp\Fixtures\ConditionalTool;
use Tests\TestHelpers\McpProtocolRequests;
use Tymon\JWTAuth\Facades\JWTAuth;

uses(McpProtocolRequests::class);

beforeEach(function () {
    $this->registerMcpFixture();
});

it('requires real authentication on every fixture HTTP method', function (string $method) {
    $this->json($method, '/__tests/mcp')->assertUnauthorized();
})->with(['POST', 'GET', 'DELETE']);

it('authenticates a real login bearer after clearing cached guards and rejects the next credentialless request', function () {
    $user = $this->createUser();
    $login = $this->postJson('/login', [
        'email' => $user->email,
        'password' => 'Abcd@1234',
    ])->assertSuccessful();
    $token = $login->json('token');
    expect($token)->toBeString()->not->toBeEmpty();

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
    $this->mcpRequest('ping')->assertUnauthorized();
});

it('discovers the modern protocol without initialization and advertises only fixture capabilities', function () {
    $this->actingAsUser();

    $response = $this->mcpRequest('server/discover')
        ->assertOk()
        ->assertHeader('Content-Type', 'application/json')
        ->assertHeaderMissing('Mcp-Session-Id')
        ->assertJsonPath('jsonrpc', '2.0')
        ->assertJsonPath('result.resultType', 'complete')
        ->assertJsonPath('result.supportedVersions', ['2026-07-28'])
        ->assertJsonPath('result.capabilities', ['tools' => ['listChanged' => false]])
        ->assertJsonPath('result.ttlMs', 0)
        ->assertJsonPath('result.cacheScope', 'private');

    expect($response->json('result._meta')[MetaKey::SERVER_INFO->value])
        ->toMatchArray(['name' => 'Formy protocol qualification fixture', 'version' => '1.0.0-test']);
});

it('rejects an unsupported modern version and permits a retry with a supported version', function () {
    $this->actingAsUser();

    $this->mcpRequest('ping', ['_meta' => $this->mcpMeta('2099-01-01')])
        ->assertStatus(400)
        ->assertJsonPath('error.code', -32022)
        ->assertJsonPath('error.data.requested', '2099-01-01')
        ->assertJsonPath('error.data.supported', ['2026-07-28']);

    $this->mcpRequest('ping')->assertOk()->assertJsonPath('result.resultType', 'complete');
});

it('rejects missing and mismatched modern mirrored headers', function (string $header, string $value) {
    $this->actingAsUser();

    $this->mcpRequest('tools/call', [
        'name' => 'fixture_echo',
        'arguments' => ['message' => 'header-check'],
    ], [$header => $value])
        ->assertStatus(400)
        ->assertJsonPath('error.code', -32020)
        ->assertJsonMissingPath('result');
})->with([
    'missing version' => ['MCP-Protocol-Version', ''],
    'wrong version' => ['MCP-Protocol-Version', '2025-11-25'],
    'missing method' => ['Mcp-Method', ''],
    'wrong method' => ['Mcp-Method', 'ping'],
    'missing name' => ['Mcp-Name', ''],
    'wrong name' => ['Mcp-Name', 'fixture_error'],
]);

it('accepts the specified Base64 sentinel encoding for a mirrored name', function () {
    $this->actingAsUser();

    $this->mcpRequest('tools/call', [
        'name' => 'fixture_echo',
        'arguments' => ['message' => 'encoded-header'],
    ], ['Mcp-Name' => '=?base64?' . base64_encode('fixture_echo') . '?='])
        ->assertOk()->assertJsonPath('result.structuredContent.echo', 'encoded-header');
});

it('requires a valid capabilities object on a modern request', function (mixed $capabilities) {
    $this->actingAsUser();
    $meta = $this->mcpMeta();
    $meta[MetaKey::CLIENT_CAPABILITIES->value] = $capabilities;

    $this->mcpRequest('ping', ['_meta' => $meta])
        ->assertStatus(400)
        ->assertJsonPath('error.code', -32602);
})->with([null, 'tools', true, [['tools']]]);

it('rejects a modern request missing a required era metadata member', function (string $missing) {
    $this->actingAsUser();
    $meta = $this->mcpMeta();
    unset($meta[$missing]);

    $this->mcpRequest('ping', ['_meta' => $meta])
        ->assertStatus(400)
        ->assertJsonPath('error.code', -32602);
})->with([MetaKey::PROTOCOL_VERSION->value, MetaKey::CLIENT_CAPABILITIES->value]);

it('publishes bounded input and structured output schemas and annotation hints', function () {
    $this->actingAsUser();
    $response = $this->mcpRequest('tools/list')->assertOk();
    $tool = $response->json('result.tools.0');

    expect($tool['name'])->toBe('fixture_echo')
        ->and($tool['inputSchema']['type'])->toBe('object')
        ->and($tool['inputSchema']['required'])->toBe(['message'])
        ->and($tool['inputSchema']['properties']['message'])
        ->toMatchArray(['type' => 'string', 'maxLength' => 80])
        ->and($tool['outputSchema']['required'])->toBe(['echo', 'length'])
        ->and($tool['outputSchema']['properties']['length']['type'])->toBe('integer')
        ->and($tool['annotations'])->toBe([
            'readOnlyHint' => true,
            'destructiveHint' => false,
            'idempotentHint' => true,
            'openWorldHint' => false,
        ]);
});

it('returns matching structured content and tools-only text fallback with a stable request ID', function () {
    $this->actingAsUser();
    $message = json_decode('"\u05e9\u05dc\u05d5\u05dd"', flags: JSON_THROW_ON_ERROR);

    $response = $this->mcpRequest('tools/call', [
        'name' => 'fixture_echo',
        'arguments' => ['message' => $message],
    ], id: 'qualification-echo')
        ->assertOk()
        ->assertJsonPath('id', 'qualification-echo')
        ->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent', ['echo' => $message, 'length' => 4])
        ->assertJsonPath('result.content.0.type', 'text');

    expect(json_decode($response->json('result.content.0.text'), true, flags: JSON_THROW_ON_ERROR))
        ->toBe($response->json('result.structuredContent'))
        ->and(app()->bound('mcp.request'))->toBeFalse();
});

it('applies explicit handler validation at the advertised boundary', function (array $arguments) {
    $this->actingAsUser();

    $this->mcpRequest('tools/call', ['name' => 'fixture_echo', 'arguments' => $arguments])
        ->assertOk()
        ->assertJsonPath('result.isError', true)
        ->assertJsonMissingPath('error')
        ->assertJsonMissingPath('result.structuredContent');
})->with([
    'missing' => [[]],
    'wrong type' => [['message' => ['not a string']]],
    'over limit' => [['message' => str_repeat('a', 81)]],
]);

it('accepts the exact declared input length limit', function () {
    $this->actingAsUser();

    $this->mcpRequest('tools/call', [
        'name' => 'fixture_echo',
        'arguments' => ['message' => str_repeat('a', 80)],
    ])->assertOk()->assertJsonPath('result.structuredContent.length', 80);
});

it('streams request-scoped progress followed by exactly one final result', function () {
    $this->actingAsUser();
    $response = $this->mcpRequest('tools/call', [
        'name' => 'fixture_stream',
        '_meta' => [...$this->mcpMeta(), 'progressToken' => 'progress-7'],
    ], id: 'stream-7')
        ->assertOk()
        ->assertStreamed()
        ->assertHeader('Content-Type', 'text/event-stream; charset=utf-8')
        ->assertHeader('X-Accel-Buffering', 'no')
        ->assertHeaderMissing('Mcp-Session-Id');
    $messages = $this->mcpStreamMessages($response);

    expect($messages)->toHaveCount(2)
        ->and($messages[0])->toMatchArray([
            'jsonrpc' => '2.0',
            'method' => 'notifications/progress',
            'params' => ['progressToken' => 'progress-7', 'progress' => 1, 'total' => 1],
        ])
        ->and($messages[0])->not->toHaveKey('id')
        ->and($messages[1]['id'])->toBe('stream-7')
        ->and($messages[1]['result']['structuredContent'])->toBe(['complete' => true])
        ->and($messages[1]['result']['isError'])->toBeFalse()
        ->and(app()->bound('mcp.request'))->toBeFalse();

    $this->mcpRequest('ping', id: 'after-stream')
        ->assertOk()
        ->assertHeader('Content-Type', 'application/json')
        ->assertJsonPath('id', 'after-stream');
});

it('paginates deterministically and caps an oversized catalogue page', function () {
    $this->actingAsUser();
    $names = [];
    $cursor = null;

    for ($page = 0; $page < 3; $page++) {
        $response = $this->mcpRequest('tools/list', $cursor === null ? [] : ['cursor' => $cursor])->assertOk();
        $names = [...$names, ...array_column($response->json('result.tools'), 'name')];
        $cursor = $response->json('result.nextCursor');
    }

    expect($names)->toBe([
        'fixture_echo', 'fixture_stream', 'fixture_unvalidated_schema', 'fixture_invalid_output', 'fixture_error',
    ])->and($cursor)->toBeNull();

    $this->mcpRequest('tools/list', ['per_page' => 999])
        ->assertOk()
        ->assertJsonCount(3, 'result.tools');
});

it('rechecks conditional registration for discovery and direct invocation on each authenticated request', function () {
    $this->actingAsUser($this->createUser(['email' => ConditionalTool::ALLOWED_EMAIL]));
    $this->mcpRequest('tools/list', ['per_page' => 3])
        ->assertOk()
        ->assertJsonPath('result.tools.2.name', 'fixture_conditional');
    $this->mcpRequest('tools/call', ['name' => 'fixture_conditional'])
        ->assertOk()
        ->assertJsonPath('result.content.0.text', 'conditional-fixture-result');

    $this->actingAsGuest();
    $this->actingAsUser($this->createUser(['email' => 'hidden-mcp-fixture@example.test']));
    $this->mcpRequest('tools/list', ['per_page' => 3])
        ->assertOk()
        ->assertJsonPath('result.tools.2.name', 'fixture_unvalidated_schema');
    $this->mcpRequest('tools/call', ['name' => 'fixture_conditional'])
        ->assertStatus(400)
        ->assertJsonPath('error.code', -32602);
});

it('distinguishes unknown protocol methods from missing tools and tool failures', function () {
    $this->actingAsUser();

    $this->mcpRequest('unknown/method')->assertStatus(404)->assertJsonPath('error.code', -32601);
    $this->mcpRequest('tools/call', ['name' => 'missing_tool'])
        ->assertStatus(400)->assertJsonPath('error.code', -32602);
    $this->mcpRequest('tools/call', ['name' => 'fixture_error', 'arguments' => ['mode' => 'error']])
        ->assertOk()->assertJsonPath('result.isError', true)
        ->assertJsonPath('result.content.0.text', 'synthetic_denial');
});

it('redacts unexpected handler exceptions when application debugging is disabled', function () {
    $this->actingAsUser();

    $this->mcpRequest('tools/call', ['name' => 'fixture_error', 'arguments' => ['mode' => 'exception']])
        ->assertOk()
        ->assertJsonPath('result.isError', true)
        ->assertJsonPath('result.content.0.text', 'An internal server error occurred.')
        ->assertDontSee('synthetic-sensitive-exception-detail');
});

it('rejects malformed JSON and malformed JSON-RPC envelopes', function (string $body, int $code) {
    $this->actingAsUser();

    $this->call('POST', '/__tests/mcp', server: [
        'CONTENT_TYPE' => 'application/json',
        'HTTP_ACCEPT' => 'application/json, text/event-stream',
    ], content: $body)->assertStatus(400)->assertJsonPath('error.code', $code);
})->with([
    'invalid JSON' => ['{', -32700],
    'wrong JSON-RPC version' => ['{"jsonrpc":"1.0","id":1,"method":"ping"}', -32600],
    'missing method' => ['{"jsonrpc":"2.0","id":1}', -32600],
    'invalid ID' => ['{"jsonrpc":"2.0","id":true,"method":"ping"}', -32600],
    'scalar params' => ['{"jsonrpc":"2.0","id":1,"method":"ping","params":"invalid"}', -32602],
    'list params' => ['{"jsonrpc":"2.0","id":1,"method":"ping","params":[1]}', -32602],
    'batch' => ['[{"jsonrpc":"2.0","id":1,"method":"ping"}]', -32600],
]);

it('handles supported legacy initialization and stateless follow-up calls separately from modern metadata', function (string $version) {
    $this->actingAsUser();

    $this->legacyMcpRequest('initialize', [
        'protocolVersion' => $version,
        'capabilities' => (object) [],
        'clientInfo' => ['name' => 'legacy-contract-fixture', 'version' => '1'],
    ])->assertOk()
        ->assertJsonPath('result.protocolVersion', $version)
        ->assertHeaderMissing('Mcp-Session-Id');

    $this->postJson('/__tests/mcp', ['jsonrpc' => '2.0', 'method' => 'notifications/initialized'])
        ->assertStatus(202)->assertContent('');
    $this->legacyMcpRequest('tools/list', headers: ['MCP-Protocol-Version' => $version])
        ->assertOk()->assertJsonPath('result.tools.0.name', 'fixture_echo');
    $this->legacyMcpRequest('tools/call', [
        'name' => 'fixture_echo',
        'arguments' => ['message' => 'legacy'],
    ], ['MCP-Protocol-Version' => $version])
        ->assertOk()->assertJsonPath('result.structuredContent.echo', 'legacy');
})->with(['2025-11-25', '2025-06-18']);

it('offers its preferred legacy revision for an unsupported initialization request', function (string $version) {
    $this->actingAsUser();

    $this->legacyMcpRequest('initialize', ['protocolVersion' => $version])
        ->assertOk()->assertJsonPath('result.protocolVersion', '2025-11-25');
})->with(['2024-11-05', '2025-03-26', '2099-01-01']);

it('does not offer a legacy GET stream or DELETE session lifecycle', function (string $method) {
    $this->actingAsUser();

    $this->json($method, '/__tests/mcp')->assertStatus(405)->assertHeader('Allow', 'POST');
})->with(['GET', 'DELETE']);
