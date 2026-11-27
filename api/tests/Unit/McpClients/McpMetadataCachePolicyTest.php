<?php

use App\Service\Mcp\Clients\McpClientMetadataLimits;
use App\Service\Mcp\Clients\McpFetchedClientMetadata;
use App\Service\Mcp\Clients\McpMetadataCachePolicy;

it('bounds successful metadata cache age without caching errors or using heuristic freshness', function (array $headers, int $expected) {
    $policy = new McpMetadataCachePolicy(new McpClientMetadataLimits());
    expect($policy->seconds(new McpFetchedClientMetadata('{}', $headers, 1800000000)))->toBe($expected);
})->with([
    [[], 0],
    [['Cache-Control' => ['public, max-age=120']], 120],
    [['Cache-Control' => ['max-age=99999999']], 300],
    [['Cache-Control' => ['max-age=120'], 'Age' => ['30']], 90],
    [['Cache-Control' => ['max-age=120'], 'Age' => ['121']], 0],
    [['Cache-Control' => ['no-store, max-age=120']], 0],
    [['Cache-Control' => ['no-cache, max-age=120']], 0],
    [['Cache-Control' => ['private, max-age=120']], 0],
    [['Cache-Control' => ['max-age=120, max-age=300']], 0],
    [['Cache-Control' => ['max-age=-1']], 0],
    [['Cache-Control' => ['max-age=1e8']], 0],
    [['Cache-Control' => ['max-age="120"']], 0],
    [['Cache-Control' => ['max-age=120', 'max-age=300']], 0],
    [['Cache-Control' => ['max-age=120'], 'Age' => ['-1']], 0],
    [['Cache-Control' => ['max-age=120'], 'Age' => ['1', '2']], 0],
    [['Cache-Control' => ['max-age=120'], 'Set-Cookie' => ['untrusted=ignored']], 0],
    [['Cache-Control' => ['max-age=120'], 'Vary' => ['*']], 0],
    [['Cache-Control' => ['max-age=120'], 'Date' => ['invalid']], 0],
    [['Expires' => ['Wed, 01 Jan 2030 00:00:00 GMT']], 0],
]);

it('accounts for HTTP Date and rejects future date poisoning', function () {
    $policy = new McpMetadataCachePolicy(new McpClientMetadataLimits());
    $now = 1800000000;
    expect($policy->seconds(new McpFetchedClientMetadata('{}', [
        'Cache-Control' => ['max-age=120'], 'Date' => [gmdate(DATE_RFC7231, $now - 90)],
    ], $now)))->toBe(30);
    expect($policy->seconds(new McpFetchedClientMetadata('{}', [
        'Cache-Control' => ['max-age=120'], 'Date' => [gmdate(DATE_RFC7231, $now + 300)],
    ], $now)))->toBe(0);
});
