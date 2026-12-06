<?php

use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Laravel\Mcp\Enums\MetaKey;
use Tests\TestHelpers\GuardedMcpRequests;

uses(GuardedMcpRequests::class);

beforeEach(function () {
    $this->registerGuardedMcpFixture();
    $this->actingAsUser();
});

it('rejects non-object envelopes, JSON responses, invalid IDs and object-list confusion before dispatch', function (string $body, int $code) {
    $this->guardedRawRequest($body)->assertStatus(400)->assertJsonPath('error.code', $code)
        ->assertHeader('Cache-Control', 'max-age=0, no-store, private');
    expect($this->guardedDispatchCount())->toBe(0);
})->with([
    ['{', -32700],
    ['null', -32600],
    ['42', -32600],
    ['"scalar"', -32600],
    ['[]', -32600],
    ['[{"jsonrpc":"2.0","id":1,"method":"ping"}]', -32600],
    ['{"jsonrpc":"2.0","id":1,"result":{}}', -32600],
    ['{"jsonrpc":"1.0","id":1,"method":"ping"}', -32600],
    ['{"jsonrpc":"2.0","id":null,"method":"ping"}', -32600],
    ['{"jsonrpc":"2.0","id":true,"method":"ping"}', -32600],
    ['{"jsonrpc":"2.0","id":1.5,"method":"ping"}', -32600],
    ['{"jsonrpc":"2.0","id":9007199254740992,"method":"ping"}', -32600],
    ['{"jsonrpc":"2.0","id":1,"method":"ping","params":[]}', -32602],
    ['{"jsonrpc":"2.0","id":1,"method":"ping","params":null}', -32602],
    ['{"jsonrpc":"2.0","id":1,"method":"ping","params":{"_meta":[]}}', -32602],
]);

it('rejects empty list arguments instead of allowing the SDK to convert them to an object', function () {
    $this->mcpRequest('tools/call', ['name' => 'fixture_echo', 'arguments' => []])
        ->assertStatus(400)->assertJsonPath('error.code', -32602);
    expect($this->guardedDispatchCount())->toBe(0);
});

it('closes every absent or malformed metadata modern-header bypass', function (array $params) {
    $this->legacyMcpRequest('ping', $params, ['MCP-Protocol-Version' => '2026-07-28', 'Mcp-Method' => 'ping'])
        ->assertStatus(400)->assertJsonPath('error.code', -32602);
    expect($this->guardedDispatchCount())->toBe(0);
})->with([
    'absent' => [[]],
    'empty object' => [['_meta' => (object) []]],
    'empty list' => [['_meta' => []]],
    'null' => [['_meta' => null]],
    'string' => [['_meta' => 'invalid']],
    'list' => [['_meta' => ['invalid']]],
    'client identity only' => [['_meta' => [MetaKey::CLIENT_INFO->value => ['name' => 'client', 'version' => '1']]]],
    'version only' => [['_meta' => [MetaKey::PROTOCOL_VERSION->value => '2026-07-28']]],
    'capabilities only' => [['_meta' => [MetaKey::CLIENT_CAPABILITIES->value => (object) []]]],
]);

it('never treats unknown version headers as permission to use legacy handling', function (string $header) {
    $this->legacyMcpRequest('ping', headers: ['MCP-Protocol-Version' => $header])
        ->assertStatus(400)->assertJsonPath('error.code', -32022);
})->with(['2099-01-01', '2025-03-26', '2024-11-05', 'arbitrary-version']);

it('requires modern client identity and object-shaped capabilities', function (string $key, mixed $value) {
    $meta = $this->mcpMeta();
    $meta[$key] = $value;
    $this->mcpRequest('ping', ['_meta' => $meta])->assertStatus(400)->assertJsonPath('error.code', -32602);
})->with([
    [MetaKey::CLIENT_CAPABILITIES->value, []],
    [MetaKey::CLIENT_CAPABILITIES->value, true],
    [MetaKey::CLIENT_INFO->value, []],
    [MetaKey::CLIENT_INFO->value, null],
    [MetaKey::CLIENT_INFO->value, ['name' => 'only-name']],
    [MetaKey::CLIENT_INFO->value, ['name' => '', 'version' => '1']],
    [MetaKey::CLIENT_INFO->value, ['name' => 'client', 'version' => 1]],
]);

it('rejects legacy revisions supplied through modern metadata', function () {
    $this->mcpRequest('ping', ['_meta' => $this->mcpMeta('2025-11-25')])
        ->assertStatus(400)->assertJsonPath('error.code', -32602);
});

it('checks mirrored headers even when a legitimate legacy header selects the era', function (string $header, string $value) {
    $this->legacyMcpRequest('tools/call', [
        'name' => 'fixture_echo', 'arguments' => ['message' => 'not-dispatched'],
    ], ['MCP-Protocol-Version' => '2025-11-25', $header => $value])
        ->assertStatus(400)->assertJsonPath('error.code', -32020);
    expect($this->guardedDispatchCount())->toBe(0);
})->with([['Mcp-Method', 'ping'], ['Mcp-Name', 'fixture_error']]);

it('requires every modern mirror to match its body value', function (string $header, string $value) {
    $this->mcpRequest('tools/call', [
        'name' => 'fixture_echo', 'arguments' => ['message' => 'not-dispatched'],
    ], [$header => $value])
        ->assertStatus(400)->assertJsonPath('error.code', -32020);
    expect($this->guardedDispatchCount())->toBe(0);
})->with([
    ['MCP-Protocol-Version', ''],
    ['MCP-Protocol-Version', '2025-11-25'],
    ['Mcp-Method', ''],
    ['Mcp-Method', 'tools/list'],
    ['Mcp-Name', ''],
    ['Mcp-Name', 'fixture_error'],
    ['Mcp-Name', "fixture_echo\ninjected"],
]);

it('accepts canonical Base64 sentinel names but rejects malformed or ambiguous encodings', function (string $nameHeader, bool $valid) {
    $response = $this->mcpRequest('tools/call', [
        'name' => 'fixture_echo', 'arguments' => ['message' => 'encoded'],
    ], ['Mcp-Name' => $nameHeader]);
    if ($valid) {
        $response->assertOk()->assertJsonPath('result.structuredContent.echo', 'encoded');
    } else {
        $response->assertStatus(400)->assertJsonPath('error.code', -32020);
        expect($this->guardedDispatchCount())->toBe(0);
    }
})->with([
    ['=?base64?' . base64_encode('fixture_echo') . '?=', true],
    ['=?base64?%%%?=', false],
    ['=?base64?' . base64_encode('fixture_echo'), false],
    ['=?base64?' . base64_encode('fixture_echo') . '=?=', false],
    ['=?base64?' . base64_encode("\xff") . '?=', false],
    [' fixture_echo', false],
    ["fixture_echo\t", false],
]);

it('compares encoded UTF-8 and literal sentinel names without reflecting malformed headers', function (string $name) {
    $header = '=?base64?' . base64_encode($name) . '?=';
    $this->mcpRequest('tools/call', ['name' => $name, 'arguments' => (object) []], ['Mcp-Name' => $header])
        ->assertStatus(400)->assertJsonPath('error.code', -32602);
    expect($this->guardedDispatchCount())->toBe(1);
})->with([
    '=?base64?literal?=',
    json_decode('"\u05e9\u05dc\u05d5\u05dd"', flags: JSON_THROW_ON_ERROR),
]);

it('rejects an extraneous mirrored name for a nameless method', function () {
    $this->mcpRequest('ping', headers: ['Mcp-Name' => 'untrusted-routing-value'])
        ->assertStatus(400)->assertJsonPath('error.code', -32020)->assertDontSee('untrusted-routing-value');
});

it('validates present origins exactly without requiring Origin from non-browser clients', function (string $origin, int $status) {
    $this->mcpRequest('ping', headers: ['Origin' => $origin])->assertStatus($status);
})->with([
    ['https://client.example.test', 200],
    ['https://CLIENT.example.test:443', 200],
    ['https://client.example.test.evil.test', 403],
    ['https://client.example.test/path', 403],
    ['https://client.example.test/', 403],
    ['https://client.example.test:444', 403],
    ['https://user@client.example.test', 403],
    ['https://client.example.test#fragment', 403],
    ['https://client.example.test https://evil.example.test', 403],
    ['null', 403],
    ['', 403],
]);

it('uses original Accept preferences despite the application global JSON rewrite', function (string $accept, int $status) {
    $this->mcpRequest('ping', headers: ['Accept' => $accept])->assertStatus($status);
})->with([
    ['application/json, text/event-stream', 200],
    ['text/event-stream;q=0.5, application/json;q=0.8', 200],
    ['application/*, text/*', 200],
    ['*/*', 200],
    ['text/html', 406],
    ['application/json', 406],
    ['text/event-stream', 406],
    ['application/json, text/event-stream;q=0', 406],
    ['application/json;q=0, */*;q=1', 406],
    ['', 406],
]);

it('requires JSON UTF-8 media types and does not silently accept encoded bodies', function (string $contentType, int $status) {
    $this->guardedRawRequest($this->guardedMessage(), ['CONTENT_TYPE' => $contentType])->assertStatus($status);
})->with([
    ['application/json', 200],
    ['application/json; charset=utf-8', 200],
    ['application/json; charset="UTF-8"', 200],
    ['text/plain', 415],
    ['application/octet-stream', 415],
    ['application/json; charset=iso-8859-1', 415],
]);

it('rejects compressed request bodies rather than parsing them through an unbounded decoder', function () {
    $this->guardedRawRequest($this->guardedMessage(), ['HTTP_CONTENT_ENCODING' => 'gzip'])->assertStatus(415);
});

it('enforces exact raw-body byte limits regardless of a smaller declared Content-Length', function (int $limit) {
    $raw = $this->guardedMessage();
    app()->instance(McpTransportLimits::class, new McpTransportLimits(maxBodyBytes: $limit));
    $atLimit = str_pad($raw, $limit);
    $this->guardedRawRequest($atLimit)->assertOk();
    $this->guardedRawRequest($atLimit . ' ', ['CONTENT_LENGTH' => '1'])
        ->assertStatus(413)->assertJsonPath('error.code', -32600);
    $this->guardedRawRequest($raw, ['CONTENT_LENGTH' => (string) ($limit + 1)])->assertStatus(413);
})->with([4_096, 262_144]);

it('counts JSON container depth at the documented boundary', function (int $depth) {
    app()->instance(McpTransportLimits::class, new McpTransportLimits(maxJsonDepth: $depth));
    $payload = (object) ['leaf' => 'value'];
    for ($i = 1; $i < $depth - 3; $i++) {
        $payload = (object) ['child' => $payload];
    }
    $this->mcpRequest('tools/call', ['name' => 'fixture_echo', 'arguments' => ['message' => 'depth', 'payload' => $payload]])
        ->assertOk();
    $payload = (object) ['child' => $payload];
    $this->mcpRequest('tools/call', ['name' => 'fixture_echo', 'arguments' => ['message' => 'depth', 'payload' => $payload]])
        ->assertStatus(400)->assertJsonPath('error.code', -32600);
    expect($this->guardedDispatchCount())->toBe(1);
})->with([8, 32]);

it('accepts the exact safe request ID boundaries', function (int|string $id) {
    $this->mcpRequest('ping', id: $id)->assertOk()->assertJsonPath('id', $id);
})->with([0, '', -9_007_199_254_740_991, 9_007_199_254_740_991, str_repeat('i', 128)]);

it('rejects request ID and method byte lengths beyond their configured boundaries', function () {
    $this->mcpRequest('ping', id: str_repeat('i', 129))->assertStatus(400)->assertJsonPath('error.code', -32600);
    $this->mcpRequest(str_repeat('a', 128))->assertStatus(404)->assertJsonPath('error.code', -32601);
    $this->mcpRequest(str_repeat('a', 129))->assertStatus(400)->assertJsonPath('error.code', -32600);
});

it('bounds tool names and mirrored headers without imposing ASCII on UTF-8 names', function () {
    app()->instance(McpTransportLimits::class, new McpTransportLimits(maxNameBytes: 12, maxHeaderBytes: 128));
    $this->mcpRequest('tools/call', ['name' => 'fixture_echo', 'arguments' => ['message' => 'at-limit']])->assertOk();
    $this->mcpRequest('tools/call', ['name' => 'fixture_echoX'])->assertStatus(400)->assertJsonPath('error.code', -32602);
    $this->mcpRequest('tools/call', ['name' => 'fixture_echo'], ['Mcp-Name' => str_repeat('x', 129)])
        ->assertStatus(400)->assertJsonPath('error.code', -32020);
});

it('rejects non-positive, oversized or non-integer catalogue page requests', function (mixed $size) {
    $this->mcpRequest('tools/list', ['per_page' => $size])->assertStatus(400)->assertJsonPath('error.code', -32602);
})->with([0, -1, 4, '2', true, 1.5, null]);

it('rejects malformed, forged-shape and out-of-bound catalogue cursors', function (mixed $cursor) {
    $this->mcpRequest('tools/list', ['cursor' => $cursor])->assertStatus(400)->assertJsonPath('error.code', -32602);
})->with([
    '', 'not-a-cursor', 1, null,
    base64_encode('[]'),
    base64_encode('{"offset":0}'),
    base64_encode('{"offset":-1}'),
    base64_encode('{"offset":4}'),
    base64_encode('{"offset":"1"}'),
    base64_encode('{"offset":1,"extra":true}'),
    base64_encode('{"offset":1,"offset":2}'),
    base64_encode('{"offset":1e0}'),
    base64_encode('{ "offset": 1 }'),
    base64_encode('{"offset":1}') . '=',
    str_repeat('a', 257),
]);

it('enforces the configured cursor byte limit at its exact encoded boundary', function () {
    app()->instance(McpTransportLimits::class, new McpTransportLimits(maxCursorBytes: 16));
    $cursor = base64_encode('{"offset":1}');
    expect(strlen($cursor))->toBe(16);
    $this->mcpRequest('tools/list', ['cursor' => $cursor])->assertOk();
    $this->mcpRequest('tools/list', ['cursor' => $cursor . '='])->assertStatus(400);
});

it('rejects optional task and multi-round-trip parameters instead of silently ignoring them', function (string $parameter) {
    $this->mcpRequest('tools/call', [
        'name' => 'fixture_echo', 'arguments' => ['message' => 'not-executed'], $parameter => (object) [],
    ])->assertStatus(400)->assertJsonPath('error.code', -32602);
    expect($this->guardedDispatchCount())->toBe(0);
})->with(['task', 'inputResponses', 'requestState']);

it('rejects duplicate HTTP metadata fields instead of validating only their first value', function (string $name, array $values, int $status) {
    $this->guardedRawRequest($this->guardedMessage(), [$name => $values])->assertStatus($status);
    expect($this->guardedDispatchCount())->toBe(0);
})->with([
    ['HTTP_MCP_PROTOCOL_VERSION', ['2026-07-28', '2025-11-25'], 400],
    ['HTTP_MCP_METHOD', ['ping', 'tools/call'], 400],
    ['HTTP_MCP_NAME', ['first', 'second'], 400],
    ['HTTP_ORIGIN', ['https://client.example.test', 'https://evil.example.test'], 403],
    ['CONTENT_TYPE', ['application/json', 'text/plain'], 400],
]);

it('requires both modern version and method headers rather than relying on body metadata alone', function (string $header) {
    $this->guardedRawRequest($this->guardedMessage(), [$header => null])->assertStatus(400)->assertJsonPath('error.code', -32020);
})->with(['HTTP_MCP_PROTOCOL_VERSION', 'HTTP_MCP_METHOD']);

it('rejects invalid Content-Length syntax without treating it as an oversized request', function (string $length) {
    $this->guardedRawRequest($this->guardedMessage(), ['CONTENT_LENGTH' => $length])->assertStatus(400);
})->with(['-1', '1.5']);

it('fails closed on an empty origin allowlist while still permitting a non-browser request', function () {
    app()->instance(McpTransportPolicy::class, new McpTransportPolicy());
    $this->mcpRequest('ping', headers: ['Origin' => 'https://client.example.test'])->assertForbidden();
    $this->mcpRequest('ping')->assertOk();
});

it('validates absent Accept and Content-Type without trusting Laravel defaults', function (string $name, int $status) {
    $this->guardedRawRequest($this->guardedMessage(), [$name => null])->assertStatus($status);
})->with([['HTTP_ACCEPT', 406], ['CONTENT_TYPE', 415]]);

it('enforces the default header byte ceiling against a syntactically valid Accept value', function () {
    $accept = str_pad('application/json, ', 4_096 - strlen('text/event-stream')) . 'text/event-stream';
    expect(strlen($accept))->toBe(4_096);
    $this->mcpRequest('ping', headers: ['Accept' => $accept])->assertOk();
    $this->mcpRequest('ping', headers: ['Accept' => str_replace(', ', ',  ', $accept)])->assertStatus(406);
});

it('enforces the default tool-name limit in UTF-8 bytes including correctly encoded mirrors', function () {
    $name = str_repeat(json_decode('"\u05e9"', flags: JSON_THROW_ON_ERROR), 1_024);
    expect(strlen($name))->toBe(2_048);
    $this->mcpRequest('tools/call', ['name' => $name])->assertStatus(400)->assertJsonPath('error.code', -32602);
    expect($this->guardedDispatchCount())->toBe(1);
    $this->mcpRequest('tools/call', ['name' => $name . 'x'])
        ->assertStatus(400)->assertJsonPath('error.message', 'A bounded tool name is required.');
    expect($this->guardedDispatchCount())->toBe(1);
});

it('classifies parse errors and unknown IDs according to the explicit supported era', function () {
    $this->guardedRawRequest('{')->assertStatus(400)->assertJsonPath('error.code', -32700)->assertJsonMissingPath('id');
    $response = $this->guardedRawRequest('{', ['HTTP_MCP_PROTOCOL_VERSION' => '2025-11-25']);
    $response->assertStatus(400)->assertJsonPath('error.code', -32700)->assertJsonPath('id', null);
    expect($response->json())->toHaveKey('id');
});

it('requires valid legacy initialize objects and consistent optional mirrored headers', function (array $params, array $headers, int $code) {
    $this->legacyMcpRequest('initialize', $params, $headers)->assertStatus(400)->assertJsonPath('error.code', $code);
})->with([
    [[], [], -32602],
    [['protocolVersion' => 'not-a-version', 'capabilities' => (object) [], 'clientInfo' => ['name' => 'legacy', 'version' => '1']], [], -32602],
    [['protocolVersion' => '2025-11-25', 'capabilities' => [], 'clientInfo' => ['name' => 'legacy', 'version' => '1']], [], -32602],
    [['protocolVersion' => '2025-11-25', 'capabilities' => (object) [], 'clientInfo' => ['name' => 'legacy']], [], -32602],
    [['protocolVersion' => '2025-11-25', 'capabilities' => (object) [], 'clientInfo' => ['name' => 'legacy', 'version' => '1']], ['MCP-Protocol-Version' => '2025-06-18'], -32020],
]);

it('bounds progress tokens without granting them any protocol or request authority', function (mixed $token, int $status) {
    $this->mcpRequest('ping', ['_meta' => [...$this->mcpMeta(), 'progressToken' => $token]])->assertStatus($status);
})->with([[str_repeat('p', 128), 200], [str_repeat('p', 129), 400], [0, 200], [null, 400], [[], 400]]);
