<?php

use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Clients\McpClientMetadataLimits;
use App\Service\Mcp\Clients\McpClientMetadataUrl;

it('preserves the exact protocol identifier independently from its network origin', function () {
    $first = McpClientMetadataUrl::from('https://CLIENT.example.com:443/client.json');
    $second = McpClientMetadataUrl::from('https://client.example.com/client.json');

    expect($first->value)->toBe('https://CLIENT.example.com:443/client.json')
        ->and($first->value)->not->toBe($second->value)
        ->and($first->origin())->toBe($second->origin())
        ->and($first->host)->toBe('client.example.com')
        ->and($first->port)->toBe(443);
});

it('retains a nondefault port for the separate explicit profile allowlist', function () {
    $url = McpClientMetadataUrl::from('https://client.example.com:8443/client.json');
    expect($url->port)->toBe(8443)->and($url->origin())->toBe('https://client.example.com:8443');
});

it('rejects unsafe or unsupported metadata identifier syntax before DNS', function (string $value) {
    expect(fn () => McpClientMetadataUrl::from($value))->toThrow(McpOAuthException::class, 'invalid_client_metadata');
})->with([
    '', 'http://client.example.com/client.json', 'file:///etc/passwd',
    'https://client.example.com', 'https://client.example.com/client.json?',
    'https://client.example.com/client.json?token=hidden', 'https://client.example.com/client.json#',
    'https://user@client.example.com/client.json', 'https://user:secret@client.example.com/client.json',
    'https://client.example.com\\@localhost/client.json', 'https://client.example.com/../client.json',
    'https://client.example.com/./client.json', 'https://client.example.com/%2e%2e/client.json',
    'https://client.example.com/%252e%252e/client.json', 'https://client.example.com/client%2fdata',
    'https://client.example.com./client.json', 'https://client.example.com:0/client.json',
    'https://client.example.com:65536/client.json', 'https://client.example.com:/client.json',
    'https://127.0.0.1/client.json', 'https://127.1/client.json', 'https://2130706433/client.json',
    'https://0x7f000001/client.json', 'https://0177.0.0.1/client.json',
    'https://[::1]/client.json', 'https://[::ffff:127.0.0.1]/client.json',
    'https://localhost/client.json', 'https://metadata.localhost/client.json',
    'https://metadata.internal/client.json', 'https://metadata.home.arpa/client.json',
    'https://metadata.local/client.json', 'https://metadata.onion/client.json',
    'https://metadata.invalid/client.json', 'https://metadata.test/client.json',
    'https://client_.example.com/client.json', 'https://-client.example.com/client.json',
    'https://client-.example.com/client.json', 'https://client..example.com/client.json',
    "https://client.example.com/client.json\n", "https://client.example.com/\0",
    'https://'.str_repeat('a', 64).'.example.com/client.json',
    'https://client.example.com/'.str_repeat('x', 2048),
]);

it('bounds every configurable metadata budget without permissive defaults', function (array $parameters) {
    expect(fn () => new McpClientMetadataLimits(...$parameters))->toThrow(InvalidArgumentException::class);
})->with([
    [['documentBytes' => 5121]], [['documentBytes' => 0]],
    [['headerBytes' => 16385]], [['totalMilliseconds' => 5001]],
    [['dnsMilliseconds' => 5001]], [['connectMilliseconds' => 5001]],
    [['maxAddresses' => 17]], [['maxConcurrent' => 9]],
    [['maxCacheSeconds' => 301]], [['fetchesPerMinute' => 121]], [['cooldownSeconds' => 0]],
]);
