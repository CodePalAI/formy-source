<?php

use App\Http\Middleware\TrustProxies;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

// infra/terraform/site_cdn.tf can put CloudFront in front of the ALB. A visitor's
// request then reaches Laravel from the ALB's private address with
// X-Forwarded-For "<visitor>, <CloudFront edge>", and every IP-keyed limiter,
// ipinfo lookup, reCAPTCHA check and signing-evidence record still has to see
// the visitor. App\Http\Middleware\TrustProxies trusts that one edge entry only
// when the request carries the secret Formy's distribution adds as an origin
// header, and only inside CloudFront's ranges: anyone can point their own
// distribution at the ALB and rewrite X-Forwarded-For with Lambda@Edge.

const EDGE_TEST_ALB = '10.40.0.23';
const EDGE_TEST_RANGES = ['64.252.64.0/18', '130.176.0.0/18'];
const EDGE_TEST_CLOUDFRONT = '64.252.68.77';
const EDGE_TEST_OTHER_CLOUDFRONT = '130.176.12.34';
const EDGE_TEST_SECRET = 'not-the-edge-secret';

beforeEach(function () {
    config([
        'trustedproxy.edge_proxies' => EDGE_TEST_RANGES,
        'trustedproxy.edge_secret' => EDGE_TEST_SECRET,
    ]);
});

function clientAddressThroughAlb(string $forwardedFor, ?string $edgeSecret = null): \Illuminate\Testing\TestResponse
{
    $headers = ['X-Forwarded-For' => $forwardedFor, 'X-Forwarded-Proto' => 'https'];
    if ($edgeSecret !== null) {
        $headers[TrustProxies::EDGE_SECRET_HEADER] = $edgeSecret;
    }

    return test()
        ->withServerVariables(['REMOTE_ADDR' => EDGE_TEST_ALB])
        ->withHeaders($headers)
        ->getJson('/client-address');
}

it('resolves the visitor rather than the CloudFront edge through Formy\'s distribution', function () {
    clientAddressThroughAlb('203.0.113.7, '.EDGE_TEST_CLOUDFRONT, EDGE_TEST_SECRET)
        ->assertOk()
        ->assertExactJson(['ip' => '203.0.113.7', 'scheme' => 'https', 'authorization_header' => false]);
});

it('keeps an address a visitor forges through Formy\'s distribution out of the result', function () {
    // The visitor sent "X-Forwarded-For: 192.0.2.50"; CloudFront appended the
    // visitor's real address and the ALB appended CloudFront's.
    clientAddressThroughAlb('192.0.2.50, 198.51.100.9, '.EDGE_TEST_CLOUDFRONT, EDGE_TEST_SECRET)
        ->assertOk()
        ->assertJsonPath('ip', '198.51.100.9');
});

it('does not trust another CloudFront distribution pointed at the origin', function (?string $presented) {
    // Someone else's distribution, with Lambda@Edge rewriting X-Forwarded-For
    // to a chosen address: it arrives from a CloudFront address, but without
    // Formy's secret, so it resolves to that edge and never to 192.0.2.50.
    clientAddressThroughAlb('192.0.2.50, '.EDGE_TEST_OTHER_CLOUDFRONT, $presented)
        ->assertOk()
        ->assertJsonPath('ip', EDGE_TEST_OTHER_CLOUDFRONT);
})->with([
    'no secret' => [null],
    'a guessed secret' => ['guess'],
]);

it('trusts only one hop when someone chains their distribution in front of Formy\'s', function () {
    // Formy's distribution adds the secret, but the hop before it is someone
    // else's CloudFront edge carrying a rewritten X-Forwarded-For.
    clientAddressThroughAlb('192.0.2.50, '.EDGE_TEST_OTHER_CLOUDFRONT.', '.EDGE_TEST_CLOUDFRONT, EDGE_TEST_SECRET)
        ->assertOk()
        ->assertJsonPath('ip', EDGE_TEST_OTHER_CLOUDFRONT);
});

it('does not trust a hop outside CloudFront even with the secret', function () {
    // A leaked secret sent straight to the ALB: the ALB appends the sender's
    // own address, which is not CloudFront's.
    clientAddressThroughAlb('192.0.2.50, 198.51.100.9', EDGE_TEST_SECRET)
        ->assertOk()
        ->assertJsonPath('ip', '198.51.100.9');
});

it('resolves requests that reach the ALB directly exactly as before', function (array $ranges, ?string $secret) {
    config(['trustedproxy.edge_proxies' => $ranges, 'trustedproxy.edge_secret' => $secret]);

    clientAddressThroughAlb('192.0.2.50, 198.51.100.9')
        ->assertOk()
        ->assertJsonPath('ip', '198.51.100.9');
})->with([
    'not configured' => [[], null],
    'configured' => [EDGE_TEST_RANGES, EDGE_TEST_SECRET],
]);

it('would hand every visitor the edge address without the edge configured', function () {
    config(['trustedproxy.edge_proxies' => [], 'trustedproxy.edge_secret' => null]);

    clientAddressThroughAlb('203.0.113.7, '.EDGE_TEST_CLOUDFRONT, EDGE_TEST_SECRET)
        ->assertOk()
        ->assertJsonPath('ip', EDGE_TEST_CLOUDFRONT);
});

it('strips the edge secret before anything downstream can log it', function () {
    Route::get('/__edge-secret-visibility', fn (Request $request) => [
        'header' => $request->headers->has(TrustProxies::EDGE_SECRET_HEADER),
        'server' => $request->server->has('HTTP_X_FORMY_EDGE_SECRET'),
    ]);

    test()
        ->withServerVariables(['REMOTE_ADDR' => EDGE_TEST_ALB])
        ->withHeaders([
            'X-Forwarded-For' => '203.0.113.7, '.EDGE_TEST_CLOUDFRONT,
            TrustProxies::EDGE_SECRET_HEADER => EDGE_TEST_SECRET,
        ])
        ->getJson('/__edge-secret-visibility')
        ->assertOk()
        ->assertExactJson(['header' => false, 'server' => false]);
});

it('reports whether an Authorization header arrived, for the deploy smoke', function () {
    test()
        ->withServerVariables(['REMOTE_ADDR' => EDGE_TEST_ALB])
        ->withHeaders(['X-Forwarded-For' => '203.0.113.7', 'Authorization' => 'Bearer deploy-smoke'])
        ->getJson('/client-address')
        ->assertOk()
        ->assertJsonPath('authorization_header', true);
});

it('reads the comma-separated ranges and the secret a deploy passes in', function () {
    $previous = [
        'FORMY_EDGE_PROXY_CIDRS' => $_SERVER['FORMY_EDGE_PROXY_CIDRS'] ?? null,
        'FORMY_EDGE_PROXY_SECRET' => $_SERVER['FORMY_EDGE_PROXY_SECRET'] ?? null,
    ];
    $_SERVER['FORMY_EDGE_PROXY_CIDRS'] = ' 64.252.64.0/18, ,130.176.0.0/18 ,';
    $_SERVER['FORMY_EDGE_PROXY_SECRET'] = EDGE_TEST_SECRET;

    try {
        $config = require base_path('config/trustedproxy.php');
    } finally {
        foreach ($previous as $name => $value) {
            if ($value === null) {
                unset($_SERVER[$name]);
            } else {
                $_SERVER[$name] = $value;
            }
        }
    }

    expect($config['edge_proxies'])->toBe(EDGE_TEST_RANGES)
        ->and($config['edge_secret'])->toBe(EDGE_TEST_SECRET);
});

it('answers without starting a session or being cached', function () {
    $response = clientAddressThroughAlb('203.0.113.7')->assertOk();

    expect($response->headers->getCookies())->toBe([])
        ->and($response->headers->get('Cache-Control'))->toContain('no-store');
});

it('ignores a forged X-Forwarded-Host when building URLs', function () {
    Route::get('/__forwarded-host-probe', fn (Request $request) => [
        'host' => $request->getHost(),
        'url' => url('/x'),
    ]);

    test()
        ->withServerVariables(['REMOTE_ADDR' => EDGE_TEST_ALB])
        ->withHeaders([
            'X-Forwarded-For' => '203.0.113.7, '.EDGE_TEST_CLOUDFRONT,
            'X-Forwarded-Host' => 'attacker.example',
            TrustProxies::EDGE_SECRET_HEADER => EDGE_TEST_SECRET,
        ])
        ->getJson('https://formy.co.il/__forwarded-host-probe')
        ->assertOk()
        ->assertExactJson(['host' => 'formy.co.il', 'url' => 'https://formy.co.il/x']);
});
