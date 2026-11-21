<?php

use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Clients\McpClientMetadataUrl;
use App\Service\Mcp\Clients\McpPublicClientAddresses;

it('denies all special-use transition multicast and noncanonical address variants', function (string $address) {
    expect(McpPublicClientAddresses::isPublic($address))->toBeFalse();
})->with([
    '0.0.0.0', '0.1.2.3', '10.255.255.255', '100.64.0.1', '100.127.255.255',
    '127.0.0.1', '127.255.255.255', '168.63.129.16', '169.254.169.254', '172.16.0.1', '172.31.255.255',
    '192.0.0.9', '192.0.0.10', '192.0.0.170', '192.0.2.1', '192.31.196.1',
    '192.52.193.1', '192.88.99.2', '192.168.1.1', '192.175.48.1', '198.18.0.1',
    '198.19.255.255', '198.51.100.1', '203.0.113.1', '224.0.0.1', '239.255.255.255',
    '240.0.0.1', '255.255.255.255', '127.1', '2130706433', '0x7f000001', '0177.0.0.1',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::808:808',
    '64:ff9b:1::1', '100::1', '100:0:0:1::1', '2001::1', '2001:1::1', '2001:1::2',
    '2001:1::3', '2001:2::1', '2001:3::1', '2001:4:112::1', '2001:10::1',
    '2001:20::1', '2001:30::1', '2001:db8::1', '2002:808:808::1', '2620:4f:8000::1',
    '3ffe::1', '3fff::1', '3fff:fff::1', '5f00::1', 'fc00::1', 'fd00::1', 'fe80::1',
    'fe80::1%en0', 'ff02::1', '4000::1', '[2606:4700:4700::1111]', 'not-an-address',
]);

it('accepts ordinary public addresses without making an HTTP request', function (string $address) {
    expect(McpPublicClientAddresses::isPublic($address))->toBeTrue();
})->with(['1.1.1.1', '8.8.8.8', '100.128.0.1', '172.32.0.1', '2001:4860:4860::8888', '2606:4700:4700::1111']);

it('rejects a mixed answer rather than choosing its apparently safe address', function () {
    $policy = new McpPublicClientAddresses();
    $url = McpClientMetadataUrl::from('https://client.example.com/client.json');
    expect(fn () => $policy->assertAllowed($url, ['1.1.1.1', '::ffff:127.0.0.1']))
        ->toThrow(McpOAuthException::class);
});

it('rejects empty non-list and oversized address sets', function (array $addresses) {
    expect(fn () => (new McpPublicClientAddresses())->assertAllowed(
        McpClientMetadataUrl::from('https://client.example.com/client.json'),
        $addresses,
    ))->toThrow(McpOAuthException::class);
})->with([[[]], [['address' => '1.1.1.1']], [array_fill(0, 17, '1.1.1.1')]]);
