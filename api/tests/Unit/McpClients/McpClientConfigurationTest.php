<?php

use App\Service\Mcp\Clients\McpClientConfiguration;
use Illuminate\Config\Repository;

function managedClientProfileConfiguration(): array
{
    return [
        'id' => 'reviewed-client', 'application_type' => 'web',
        'redirect_uris' => ['https://client.example.com/callback'],
        'scope_ceiling' => ['mcp:use', 'context.read'], 'dynamic' => true,
    ];
}

function managedClientConfiguration(mixed $profiles = null, array $changes = []): McpClientConfiguration
{
    $config = new Repository([
        'mcp' => ['formy' => [
            'clients' => ['profiles' => $profiles, 'cache_store' => 'database', 'metadata_limits' => []],
            'operations' => ['modules' => []],
        ]],
        'cache' => ['stores' => ['database' => ['driver' => 'database']]],
    ]);
    $config->set($changes);

    return new McpClientConfiguration($config);
}

it('distinguishes uninstalled managed clients from an explicit closed empty selection', function () {
    expect(managedClientConfiguration()->configured())->toBeFalse()
        ->and(managedClientConfiguration()->required())->toBeFalse()
        ->and(managedClientConfiguration('[]')->configured())->toBeTrue()
        ->and(managedClientConfiguration('[]')->profiles()->fingerprints())->toBe([]);
});

it('matches the existing OAuth exposure gate for managed installation requirements', function (mixed $flag, bool $required) {
    expect(managedClientConfiguration(changes: ['mcp.formy.oauth.enabled' => $flag])->required())->toBe($required);
})->with([
    [true, true], [1, true], ['1', true], ['true', true],
    [false, false], [0, false], ['0', false], ['', false], [null, false],
]);

it('parses explicit reviewed profiles without widening their scopes or dropping a branch', function () {
    $first = managedClientProfileConfiguration();
    $second = [...$first, 'id' => 'another-client', 'redirect_uris' => ['https://another.example.com/callback']];
    $configuration = managedClientConfiguration(json_encode([$first, $second], JSON_THROW_ON_ERROR));
    expect($configuration->profiles()->fingerprints())->toHaveKeys(['reviewed-client', 'another-client'])
        ->and($configuration->profiles()->get('reviewed-client')->scopeCeiling)->toBe(['mcp:use', 'context.read'])
        ->and($configuration->cacheStore())->toBe('database')
        ->and($configuration->limits()->documentBytes)->toBe(5120);
});

it('rejects malformed oversized ambiguous or unsupported profile lists', function (mixed $value) {
    expect(fn () => managedClientConfiguration($value)->profiles())->toThrow(InvalidArgumentException::class);
})->with([
    'invalid JSON' => ['['],
    'object root' => ['{}'],
    'JSON null' => ['null'],
    'null' => [null],
    'boolean' => [true],
    'numeric entry' => [[4]],
    'list entry' => [[[]]],
    'too many' => [array_fill(0, 65, managedClientProfileConfiguration())],
    'duplicate IDs' => [[managedClientProfileConfiguration(), managedClientProfileConfiguration()]],
    'oversized encoding' => [str_repeat(' ', 65537).'[]'],
    'duplicate fields' => ['[{"id":"first","id":"second"}]'],
    'equivalent escaped duplicate' => ['[{"id":"first","\\u0069d":"second"}]'],
]);

it('never coerces or silently supplies a managed profile authorization ceiling', function (array $changes) {
    $profile = [...managedClientProfileConfiguration(), ...$changes];
    expect(fn () => managedClientConfiguration([$profile])->profiles())->toThrow(InvalidArgumentException::class);
})->with([
    'null ceiling' => [['scope_ceiling' => null]],
    'string ceiling' => [['scope_ceiling' => 'mcp:use']],
    'unknown scope' => [['scope_ceiling' => ['mcp:use', 'unreviewed.scope']]],
    'duplicate scope' => [['scope_ceiling' => ['mcp:use', 'mcp:use']]],
    'boolean string' => [['dynamic' => 'true']],
    'null boolean' => [['localhost_ports' => null]],
    'integer boolean' => [['openai_plural_methods' => 1]],
    'string quota' => [['max_clients' => '20']],
    'floating quota' => [['max_clients' => 20.0]],
    'null method' => [['token_endpoint_auth_method' => null]],
    'unknown property' => [['automatic' => true]],
    'wildcard redirect' => [['redirect_uris' => ['https://*.example.test/callback']]],
]);

it('rejects an omitted ceiling rather than selecting future known grants', function () {
    $profile = managedClientProfileConfiguration();
    unset($profile['scope_ceiling']);
    expect(fn () => managedClientConfiguration([$profile])->profiles())->toThrow(InvalidArgumentException::class);
});

it('validates integer metadata limits through the existing bounded contract', function (mixed $limits) {
    expect(fn () => managedClientConfiguration([], ['mcp.formy.clients.metadata_limits' => $limits])->limits())
        ->toThrow(InvalidArgumentException::class);
})->with([
    'null' => [null],
    'unknown keyword' => [['max_size' => 4096]],
    'coerced integer' => [['maxConcurrent' => '4']],
    'oversized document' => [['documentBytes' => 5121]],
    'unbounded concurrency' => [['maxConcurrent' => 9]],
]);

it('requires a named configured cache without falling back to the application store', function (mixed $store) {
    expect(fn () => managedClientConfiguration([], ['mcp.formy.clients.cache_store' => $store])->cacheStore())
        ->toThrow(InvalidArgumentException::class);
})->with(['null' => [null], 'unknown' => ['unknown'], 'empty' => [''], 'nonstring' => [true]]);
