<?php

use App\Service\Mcp\Runtime\McpCatalogResponse;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Transport\McpCatalogCursor;
use App\Service\Mcp\Transport\McpTransportLimits;
use Laravel\Mcp\Transport\JsonRpcResponse;

function mcpCatalogResponseFixture(array $tools, int $bytes, int $offset = 0, ?string $next = null, array $metadata = [], int|string $id = 7): McpCatalogResponse
{
    $result = ['tools' => $tools];
    if ($next !== null) {
        $result['nextCursor'] = $next;
    }
    $response = new McpCatalogResponse(
        $id,
        $result,
        $offset,
        hash('sha256', 'catalogue'),
        new McpCatalogCursor(new McpTransportLimits()),
        new McpRuntimeLimits(maxResponseBytes: $bytes),
    );
    $response->content['result'] += $metadata;

    return $response;
}

it('retains the complete SDK serialization at the exact byte ceiling', function (int|string $id) {
    $tools = [
        ['name' => 'first', 'description' => str_repeat('a', 900)],
        ['name' => 'second', 'description' => str_repeat('b', 900)],
    ];
    $expected = JsonRpcResponse::result($id, ['tools' => $tools])->toJson(JSON_THROW_ON_ERROR);
    $exact = mcpCatalogResponseFixture($tools, strlen($expected), id: $id);
    expect($exact->toJson())->toBe($expected)
        ->and($exact->toArray()['result'])->not->toHaveKey('nextCursor');

    $smaller = mcpCatalogResponseFixture($tools, strlen($expected) - 1, id: $id);
    $page = json_decode($smaller->toJson(), true, 32, JSON_THROW_ON_ERROR);
    expect($page['result']['tools'])->toBe([$tools[0]])
        ->and(strlen($smaller->toJson()))->toBeLessThan(strlen($expected))
        ->and($smaller->toArray())->toBe($page);
})->with([7, 0, -1, str_repeat('"', 128), str_repeat("\u{05e9}", 64)]);

it('chooses the largest complete prefix and advances from the actual offset', function () {
    $tools = array_map(static fn (int $id): array => [
        'name' => 'tool_'.$id,
        'description' => str_repeat('x', 480),
    ], range(0, 49));
    $cursor = new McpCatalogCursor(new McpTransportLimits());
    $snapshot = hash('sha256', 'catalogue');
    $expected = JsonRpcResponse::result(7, [
        'tools' => array_slice($tools, 0, 9),
        'nextCursor' => $cursor->encode(49, $snapshot),
    ])->toJson(JSON_THROW_ON_ERROR);
    $response = mcpCatalogResponseFixture($tools, strlen($expected), offset: 40, next: $cursor->encode(90, $snapshot));
    $json = $response->toJson();
    $page = json_decode($json, true, 32, JSON_THROW_ON_ERROR);

    expect($json)->toBe($expected)
        ->and($page['result']['tools'])->toHaveCount(9)
        ->and($cursor->decode($page['result']['nextCursor']))->toBe(49)
        ->and($cursor->snapshot($page['result']['nextCursor']))->toBe($snapshot)
        ->and($response->toJson())->toBe($json);
});

it('budgets SDK metadata and escaped values without changing a descriptor', function (int $options) {
    $tools = [
        ['name' => 'first', 'description' => str_repeat("\u{05e9}\u{1f680}\n\"/", 120)],
        ['name' => 'second', 'description' => str_repeat('tail', 180)],
    ];
    $metadata = [
        'resultType' => 'complete',
        'cacheScope' => 'private',
        'ttlMs' => 0,
        '_meta' => ['io.modelcontextprotocol/serverInfo' => ['name' => str_repeat('Formy', 120), 'version' => '1']],
    ];
    $cursor = new McpCatalogCursor(new McpTransportLimits());
    $expected = JsonRpcResponse::result(7, [
        'tools' => [$tools[0]],
        'nextCursor' => $cursor->encode(1, hash('sha256', 'catalogue')),
        ...$metadata,
    ])->toJson($options | JSON_THROW_ON_ERROR);
    $response = mcpCatalogResponseFixture($tools, strlen($expected), metadata: $metadata);
    $json = $response->toJson($options);
    $page = json_decode($json, true, 32, JSON_THROW_ON_ERROR);

    expect(strlen($json))->toBe(strlen($expected))
        ->and($page['result']['tools'])->toBe([$tools[0]])
        ->and(array_intersect_key($page['result'], $metadata))->toBe($metadata)
        ->and($response->toArray())->toBe($page);
})->with([0, JSON_PRETTY_PRINT, JSON_UNESCAPED_SLASHES]);

it('never skips an unpageable descriptor or emits an empty continuation', function () {
    $tools = [
        ['name' => 'too_large', 'description' => str_repeat('x', 2000)],
        ['name' => 'later', 'description' => 'must not bypass the first tool'],
    ];
    $response = mcpCatalogResponseFixture($tools, 1024);
    $original = $response->toArray();

    expect(fn () => $response->toJson())->toThrow(LengthException::class)
        ->and($response->toArray())->toBe($original);
});

it('rejects an unpageable singleton or empty enriched response', function (array $tools) {
    $response = mcpCatalogResponseFixture($tools, 1024, metadata: ['_meta' => ['serverInfo' => str_repeat('x', 2000)]]);
    expect(fn () => $response->toJson())->toThrow(LengthException::class);
})->with([
    'singleton' => [[['name' => 'only']]],
    'empty' => [[]],
]);

it('retains a fitting empty catalogue without an invented continuation', function () {
    $response = mcpCatalogResponseFixture([], 1024);
    expect(json_decode($response->toJson(), true, 32, JSON_THROW_ON_ERROR)['result'])->toBe(['tools' => []]);
});

it('surfaces non-serializable server output instead of returning an empty payload', function () {
    $response = mcpCatalogResponseFixture([['name' => 'invalid', 'description' => "\xff"]], 1024);
    expect(fn () => $response->toJson())->toThrow(JsonException::class);
});

it('preserves object versus list shapes while traversing every bounded page', function () {
    $tools = array_map(static fn (int $id): array => [
        'name' => 'tool_'.$id,
        'description' => str_repeat('x', 400),
        'inputSchema' => ['type' => 'object', 'properties' => new stdClass(), 'required' => [], 'additionalProperties' => false],
    ], range(0, 49));
    $cursors = new McpCatalogCursor(new McpTransportLimits());
    $offset = 0;
    $seen = [];
    do {
        $response = mcpCatalogResponseFixture(array_slice($tools, $offset), 4000, offset: $offset);
        $message = $response->toJson();
        $result = json_decode($message, false, 32, JSON_THROW_ON_ERROR)->result;
        expect(strlen($message))->toBeLessThanOrEqual(4000)
            ->and($result->tools)->not->toBeEmpty();
        foreach ($result->tools as $tool) {
            expect($tool->inputSchema->properties)->toBeInstanceOf(stdClass::class)
                ->and($tool->inputSchema->required)->toBe([]);
            $seen[] = $tool->name;
        }
        if (isset($result->nextCursor)) {
            $next = $cursors->decode($result->nextCursor);
            expect($next)->toBe($offset + count($result->tools));
            $offset = $next;
        }
    } while (isset($result->nextCursor));

    expect($seen)->toBe(array_column($tools, 'name'));
});
