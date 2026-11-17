<?php

use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Clients\McpClientMetadata;
use App\Service\Mcp\Clients\McpClientMetadataLimits;
use App\Service\Mcp\Clients\McpClientMetadataUrl;
use App\Service\Mcp\Clients\McpMetadataDeadline;
use App\Service\Mcp\Clients\McpPinnedMetadataHttp;
use Tests\Helpers\McpMetadataOrigin;

beforeEach(function () {
    $this->origin = new McpMetadataOrigin();
});

afterEach(function () {
    $this->origin->close();
});

it('fetches one TLS-verified purpose-bound JSON document with a pinned DNS result and no ambient credentials', function () {
    $response = $this->origin->fetcher()->fetch($this->origin->url(), $this->origin->profile(), new McpMetadataDeadline(5000));
    $metadata = McpClientMetadata::cimd($this->origin->url(), $response->body, $this->origin->profile());
    expect($metadata->protocolId)->toBe($this->origin->url()->value)
        ->and($this->origin->requests('dns'))->toHaveCount(2)
        ->and($this->origin->requests())->toHaveCount(1);
    $request = $this->origin->requests()[0]['request'];
    expect($request)->toContain('GET /client.json HTTP/1.1', 'Accept: application/json', 'Accept-Encoding: identity')
        ->not->toContain('Authorization:', 'Cookie:', 'Referer:');
});

it('supports bounded request-scoped chunked metadata responses without buffering beyond the cap', function () {
    $this->origin->state(['chunked' => true]);
    $response = $this->origin->fetcher()->fetch($this->origin->url(), $this->origin->profile(), new McpMetadataDeadline(5000));
    expect(json_decode($response->body, true, 8, JSON_THROW_ON_ERROR)['client_id'])->toBe($this->origin->url()->value);
});

it('accepts exactly 5120 metadata bytes without rounding the published cap', function () {
    $body = str_pad(json_encode($this->origin->metadata(), JSON_THROW_ON_ERROR), 5120);
    $this->origin->state(['body' => $body, 'chunked' => true]);
    $response = $this->origin->fetcher()->fetch($this->origin->url(), $this->origin->profile(), new McpMetadataDeadline(5000));
    expect(strlen($response->body))->toBe(5120)
        ->and(McpClientMetadata::cimd($this->origin->url(), $response->body, $this->origin->profile())->protocolId)
        ->toBe($this->origin->url()->value);
});

it('uses maintained TCP fallback for truncated UDP while keeping the same bounded resolution', function () {
    $this->origin->state(['dns_truncated' => true]);
    $response = $this->origin->fetcher()->fetch($this->origin->url(), $this->origin->profile(), new McpMetadataDeadline(5000));
    expect($response->body)->toContain('Isolated metadata fixture')
        ->and(array_column($this->origin->requests('dns'), 'transport'))->toContain('udp', 'tcp');
});

it('does not resolve the host again after approving a DNS answer', function () {
    $this->origin->state(['dns_rebind' => true]);
    $this->origin->fetcher()->fetch($this->origin->url(), $this->origin->profile(), new McpMetadataDeadline(5000));
    expect($this->origin->requests('dns'))->toHaveCount(2)->and($this->origin->requests())->toHaveCount(1);
});

it('applies the production address policy to every actual DNS answer before connecting', function (array $addresses) {
    $this->origin->state(['addresses' => $addresses]);
    expect(fn () => $this->origin->fetcher(productionAddresses: true)->fetch(
        $this->origin->url(),
        $this->origin->profile(),
        new McpMetadataDeadline(5000)
    ))->toThrow(McpOAuthException::class, 'invalid_client_metadata');
    expect($this->origin->requests())->toBe([]);
})->with([[['127.0.0.1']], [['1.1.1.1', '127.0.0.1']], [['1.1.1.1', '::ffff:127.0.0.1']], [['100.64.0.1']]]);

it('fails closed on redirects non-200 encodings media and response size bounds', function (array $changes) {
    $this->origin->state($changes);
    expect(fn () => $this->origin->fetcher()->fetch(
        $this->origin->url(),
        $this->origin->profile(),
        new McpMetadataDeadline(5000)
    ))->toThrow(McpOAuthException::class);
    expect($this->origin->requests())->toHaveCount(1);
})->with([
    [['status' => 302, 'headers' => ['Location' => 'http://127.0.0.1/never-follow']]],
    [['status' => 304]], [['status' => 500]],
    [['headers' => ['Content-Encoding' => 'gzip'], 'body' => 'not-decoded']],
    [['headers' => ['Transfer-Encoding' => 'gzip'], 'body' => '{}']],
    [['headers' => ['Content-Type' => 'text/html']]],
    [['headers' => ['X-Padding' => str_repeat('x', 16384)]]],
    [['body' => str_repeat('x', 5121)]],
    [['body' => str_repeat('x', 5121), 'chunked' => true]],
    [['headers' => ['Content-Length' => '6000'], 'body' => '{}']],
]);

it('retains TLS certificate and hostname verification even when a socket is pinned', function () {
    $limits = new McpClientMetadataLimits();
    expect(fn () => (new McpPinnedMetadataHttp($limits))->get(
        $this->origin->url(),
        '127.0.0.1',
        new McpMetadataDeadline(5000)
    ))->toThrow(McpOAuthException::class, 'server_error');
    $wrongName = McpClientMetadataUrl::from('https://wrong.example.com:'.$this->origin->port.'/client.json');
    expect(fn () => (new McpPinnedMetadataHttp($limits, $this->origin->caBundle))->get(
        $wrongName,
        '127.0.0.1',
        new McpMetadataDeadline(5000)
    ))->toThrow(McpOAuthException::class, 'server_error');
    expect($this->origin->requests())->toBe([]);
});

it('disables ambient HTTPS proxies rather than bypassing DNS pinning', function () {
    $previous = getenv('HTTPS_PROXY');
    putenv('HTTPS_PROXY=http://127.0.0.1:'.$this->origin->port);
    try {
        $response = $this->origin->fetcher()->fetch($this->origin->url(), $this->origin->profile(), new McpMetadataDeadline(5000));
        expect($response->body)->toContain('Isolated metadata fixture')->and($this->origin->requests())->toHaveCount(1);
    } finally {
        putenv($previous === false ? 'HTTPS_PROXY' : 'HTTPS_PROXY='.$previous);
    }
});

it('cancels unanswered DNS lookups within the configured deadline without opening HTTP', function () {
    $this->origin->state(['dns_silent' => true]);
    $limits = new McpClientMetadataLimits(dnsMilliseconds: 100, connectMilliseconds: 100, totalMilliseconds: 500);
    $started = microtime(true);
    expect(fn () => $this->origin->fetcher($limits)->fetch(
        $this->origin->url(),
        $this->origin->profile(),
        new McpMetadataDeadline(500)
    ))->toThrow(McpOAuthException::class);
    // Four times the deadline, room for a busy CI runner; an unbounded lookup waits for the resolver's own 5 s.
    expect(microtime(true) - $started)->toBeLessThan(2.0)->and($this->origin->requests())->toBe([]);
});

it('bounds slow metadata headers independently from the fixture server lifetime', function () {
    // The headers come after 4 s, within the fixture process's 5 s, and twice the bound below.
    $this->origin->state(['delay_ms' => 4000]);
    $limits = new McpClientMetadataLimits(dnsMilliseconds: 100, connectMilliseconds: 100, totalMilliseconds: 300);
    $started = microtime(true);
    expect(fn () => $this->origin->fetcher($limits)->fetch(
        $this->origin->url(),
        $this->origin->profile(),
        new McpMetadataDeadline(300)
    ))->toThrow(McpOAuthException::class);
    expect(microtime(true) - $started)->toBeLessThan(2.0);
});
