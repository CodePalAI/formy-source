<?php

use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;

it('rejects non-positive finite limit configuration rather than interpreting it as unlimited', function (string $key) {
    expect(fn () => new McpTransportLimits(...[$key => 0]))->toThrow(InvalidArgumentException::class);
    expect(fn () => new McpTransportLimits(...[$key => -1]))->toThrow(InvalidArgumentException::class);
})->with([
    'maxBodyBytes', 'maxJsonDepth', 'maxIdBytes', 'maxMethodBytes', 'maxNameBytes',
    'maxHeaderBytes', 'maxCursorBytes', 'defaultPageSize', 'maxPageSize', 'maxCatalogItems',
]);

it('requires coherent depth and catalogue limits', function (array $values) {
    expect(fn () => new McpTransportLimits(...$values))->toThrow(InvalidArgumentException::class);
})->with([
    [['maxJsonDepth' => 129]],
    [['defaultPageSize' => 51]],
    [['maxPageSize' => 1001]],
]);

it('denies every present Origin by default without adding a network or host-header trust fallback', function () {
    $policy = new McpTransportPolicy();
    expect($policy->allowsOrigin('https://formy.example.test'))->toBeFalse()
        ->and($policy->allowsOrigin('null'))->toBeFalse();
});

it('accepts only explicit canonical Origin configuration', function (string $origin) {
    expect(fn () => new McpTransportPolicy(allowedOrigins: [$origin]))->toThrow(InvalidArgumentException::class);
})->with([
    '*', 'null', 'https://*.example.test', 'https://example.test/', 'https://example.test:443',
    'https://user:password@example.test', 'https://example.test?x=1', 'file://example.test',
    'https://example.test:0', 'https://example.test:65536', 'https://[not-ipv6]',
    'https://-', 'https://-example.test', 'https://example-.test',
]);

it('normalizes equivalent serialized origins without accepting prefixes, paths or alternate ports', function () {
    $policy = new McpTransportPolicy(allowedOrigins: ['https://client.example.test', 'http://[::1]:4000']);
    expect($policy->allowsOrigin('https://CLIENT.EXAMPLE.TEST:443'))->toBeTrue()
        ->and($policy->allowsOrigin('http://[::1]:4000'))->toBeTrue()
        ->and($policy->allowsOrigin('http://[::1]:4001'))->toBeFalse()
        ->and($policy->allowsOrigin('https://client.example.test.evil.test'))->toBeFalse()
        ->and($policy->allowsOrigin('https://client.example.test/'))->toBeFalse();
});

it('cannot advertise unqualified, duplicate or empty protocol sets', function (array $values) {
    expect(fn () => new McpTransportPolicy(...$values))->toThrow(InvalidArgumentException::class);
})->with([
    [['modernVersions' => ['2099-01-01']]],
    [['modernVersions' => ['2025-11-25']]],
    [['legacyVersions' => ['2025-03-26']]],
    [['legacyVersions' => ['2025-11-25', '2025-11-25']]],
    [['modernVersions' => [], 'legacyVersions' => []]],
]);
