<?php

use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Runtime\McpReadPager;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\CursorBinding;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\CursorPosition;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Transport\McpCatalogCursor;
use App\Service\Mcp\Transport\McpProtocolException;
use App\Service\Mcp\Transport\McpTransportLimits;

it('bounds complete SDK responses and cursor lifetimes', function (int $bytes, int $ttl) {
    expect(fn () => new McpRuntimeLimits($bytes, $ttl))->toThrow(InvalidArgumentException::class);
})->with([[0, 300], [1023, 300], [262145, 300], [262144, 0], [262144, 901]]);

it('bounds stored metadata before casting or materialization', function (int $bytes) {
    expect(fn () => new McpRuntimeLimits(maxSourceBytes: $bytes))->toThrow(InvalidArgumentException::class);
})->with([0, 1023, 262145]);

it('preserves legacy fixture cursors and strict permission snapshots separately', function () {
    $cursors = new McpCatalogCursor(new McpTransportLimits());
    $old = $cursors->encode(1);
    $snapshot = hash('sha256', 'a-live-revalidated-catalogue');
    $bound = $cursors->encode(2, $snapshot);

    expect($cursors->decode($old))->toBe(1)
        ->and($cursors->snapshot($old))->toBeNull()
        ->and($cursors->decode($bound))->toBe(2)
        ->and($cursors->snapshot($bound))->toBe($snapshot)
        ->and(strlen($bound))->toBeLessThanOrEqual(256);
});

it('rejects noncanonical catalogue snapshots before dispatch', function (mixed $snapshot) {
    $cursor = base64_encode(json_encode(['offset' => 1, 'snapshot' => $snapshot], JSON_THROW_ON_ERROR));
    $cursors = new McpCatalogCursor(new McpTransportLimits());

    expect(fn () => $cursors->decode($cursor))->toThrow(McpProtocolException::class);
})->with([[null], [''], [str_repeat('A', 64)], [str_repeat('a', 63)], [str_repeat('a', 65)], [false], [1], [[]]]);

it('rejects additional sort keys even in an otherwise valid encrypted ID-only cursor', function () {
    $root = dirname(__DIR__, 4);
    $schemas = OperationSchemaRegistry::fromDirectories($root.'/resources/mcp', $root.'/resources/data/forms');
    $codec = new CursorCodec(str_repeat('r', 32), static fn (): int => 100);
    $pager = new McpReadPager($schemas, new McpRuntimeLimits(), $codec);
    $binding = new CursorBinding('forms.list', 1, hash('sha256', 'fresh-authority'), (object) [
        'workspace_id' => 1, 'limit' => 1, 'order' => 'id_ascending_v1',
    ]);
    $cursor = $codec->encode($binding, new CursorPosition(1, [(object) ['kind' => 'text', 'value' => 'unexpected-sort-key']]), 30);

    expect(fn () => $pager->after((object) ['cursor' => $cursor], $binding))->toThrow(ContractViolation::class);
    $valid = $codec->encode($binding, new CursorPosition(1, []), 30);
    expect($pager->after((object) ['cursor' => $valid], $binding))->toBe(1);
});
