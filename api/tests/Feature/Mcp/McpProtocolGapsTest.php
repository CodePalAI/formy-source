<?php

use Laravel\Mcp\Enums\MetaKey;
use Tests\TestHelpers\McpProtocolRequests;

uses(McpProtocolRequests::class);

beforeEach(function () {
    $this->registerMcpFixture();
    $this->actingAsUser();
});

// These are executable observations, not accepted production behavior.
// Each gap and its release gate is recorded in docs/mcp-foundation.md.
it('records that schema publication alone does not validate tool input', function () {
    $this->mcpRequest('tools/call', ['name' => 'fixture_unvalidated_schema'])
        ->assertOk()
        ->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.content.0.text', 'handler-ran-without-validation');
});

it('records that the SDK does not enforce its published structured output schema', function () {
    $this->mcpRequest('tools/call', ['name' => 'fixture_invalid_output'])
        ->assertOk()
        ->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.success', 'not-a-boolean');
});

it('records that absent or malformed era metadata bypasses protocol and method header validation', function (array $params) {
    $this->legacyMcpRequest('ping', $params, headers: [
        'MCP-Protocol-Version' => '2099-01-01',
        'Mcp-Method' => 'not-ping',
    ])->assertOk()->assertJsonPath('result.resultType', 'complete');
})->with([
    'no metadata' => [[]],
    'empty metadata' => [['_meta' => (object) []]],
    'identity only' => [['_meta' => [
        MetaKey::CLIENT_INFO->value => ['name' => 'era-ambiguity-fixture', 'version' => '1'],
    ]]],
    'scalar metadata' => [['_meta' => 'invalid']],
    'list metadata' => [['_meta' => ['invalid']]],
]);

it('records that discovery omits legacy revisions that initialization nevertheless accepts', function () {
    $this->mcpRequest('server/discover')
        ->assertOk()->assertJsonPath('result.supportedVersions', ['2026-07-28']);
    $this->legacyMcpRequest('initialize', ['protocolVersion' => '2025-06-18'])
        ->assertOk()->assertJsonPath('result.protocolVersion', '2025-06-18');
});

it('records that no initialization or protocol session is required for a legacy-shaped call', function () {
    $this->legacyMcpRequest('tools/call', [
        'name' => 'fixture_echo',
        'arguments' => ['message' => 'uninitialized'],
    ], ['Mcp-Session-Id' => 'unknown-session'])
        ->assertOk()
        ->assertHeaderMissing('Mcp-Session-Id')
        ->assertJsonPath('result.structuredContent.echo', 'uninitialized');
});

it('records that stock pagination restarts instead of rejecting a malformed cursor', function () {
    $this->mcpRequest('tools/list', ['cursor' => 'not-a-valid-cursor'])
        ->assertOk()
        ->assertJsonPath('result.tools.0.name', 'fixture_echo')
        ->assertJsonCount(2, 'result.tools');
});

it('records that a zero catalogue page size produces a non-progressing cursor', function () {
    $response = $this->mcpRequest('tools/list', ['per_page' => 0])
        ->assertOk()->assertJsonCount(0, 'result.tools');
    $cursor = $response->json('result.nextCursor');

    expect($cursor)->toBeString()
        ->and(json_decode(base64_decode($cursor, true), true, flags: JSON_THROW_ON_ERROR))->toBe(['offset' => 0]);

    $this->mcpRequest('tools/list', ['per_page' => 0, 'cursor' => $cursor])
        ->assertOk()->assertJsonPath('result.nextCursor', $cursor);
});

it('records that JSON scalar envelopes become generic internal errors instead of invalid requests', function (string $body) {
    $this->call('POST', '/__tests/mcp', server: [
        'CONTENT_TYPE' => 'application/json',
        'HTTP_ACCEPT' => 'application/json, text/event-stream',
    ], content: $body)
        ->assertStatus(500)
        ->assertJsonPath('error.code', -32603)
        ->assertJsonPath('error.message', 'Something went wrong while processing the request.')
        ->assertJsonMissingPath('id');
})->with(['null', '42', '"scalar"']);

it('records that empty list params are indistinguishable from an object in the SDK parser', function () {
    $this->postJson('/__tests/mcp', [
        'jsonrpc' => '2.0', 'id' => 1, 'method' => 'ping', 'params' => [],
    ])->assertOk();
});

it('records that the fixture stack does not yet supply required origin or content negotiation controls', function () {
    $this->mcpRequest('ping', headers: ['Origin' => 'https://untrusted.example.test'])
        ->assertOk();
    $this->mcpRequest('ping', headers: ['Accept' => 'text/html'])
        ->assertOk();
    $this->call('POST', '/__tests/mcp', server: [
        'CONTENT_TYPE' => 'text/plain',
        'HTTP_ACCEPT' => 'text/html',
    ], content: '{"jsonrpc":"2.0","id":1,"method":"ping"}')->assertOk();
});

it('records that protocol private TTL hints do not provide HTTP no-store protection', function () {
    $response = $this->mcpRequest('tools/list')->assertOk()
        ->assertJsonPath('result.ttlMs', 0)
        ->assertJsonPath('result.cacheScope', 'private');

    expect($response->headers->get('Cache-Control'))->not->toContain('no-store');
});

it('records that cancellation notifications are accepted without an execution or session cancellation contract', function () {
    $this->postJson('/__tests/mcp', [
        'jsonrpc' => '2.0',
        'method' => 'notifications/cancelled',
        'params' => ['requestId' => 'not-an-active-request', 'reason' => 'synthetic cancellation'],
    ])->assertStatus(202)->assertContent('');

    $this->mcpRequest('ping')->assertOk();
});

it('records that subscriptions acknowledge an empty subscription and terminate immediately', function () {
    $response = $this->mcpRequest('subscriptions/listen', [
        'notifications' => ['toolsListChanged' => true],
    ])->assertOk()->assertStreamed();
    $messages = $this->mcpStreamMessages($response);

    expect($messages)->toHaveCount(2)
        ->and($messages[0]['method'])->toBe('notifications/subscriptions/acknowledged')
        ->and($messages[0]['params']['notifications'])->toBe([])
        ->and($messages[1]['result']['resultType'])->toBe('complete');
});

it('does not advertise or depend on optional tasks or sampling methods', function () {
    $this->mcpRequest('server/discover')
        ->assertOk()
        ->assertJsonMissingPath('result.capabilities.extensions')
        ->assertJsonMissingPath('result.capabilities.sampling');
    $this->mcpRequest('tasks/get', ['taskId' => 'not-a-real-task'])
        ->assertStatus(404)->assertJsonPath('error.code', -32601);
});
