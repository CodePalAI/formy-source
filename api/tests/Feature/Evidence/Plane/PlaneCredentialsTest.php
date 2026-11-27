<?php

declare(strict_types=1);

use App\Services\Evidence\Plane\Http\PlaneCredentials;
use Aws\MockHandler;
use Aws\Result;
use Aws\Sts\StsClient;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;

beforeEach(function () {
    Cache::flush();
    config([
        'evidence.plane_capture_role_arn' => 'arn:aws:iam::123456789012:role/capture',
        'evidence.plane_control_role_arn' => 'arn:aws:iam::123456789012:role/control',
        'evidence.plane_sts_region' => 'il-central-1',
    ]);
});

function h2aStsWithResults(array $results): StsClient
{
    return new StsClient(['version' => '2011-06-15', 'region' => config('evidence.plane_sts_region'), 'handler' => new MockHandler($results), 'credentials' => false]);
}

function h2aStsResult(string $key, string $secret = 'secret', string $token = 'token', ?CarbonImmutable $expires = null): Result
{
    return new Result(['Credentials' => ['AccessKeyId' => $key, 'SecretAccessKey' => $secret, 'SessionToken' => $token, 'Expiration' => $expires ?? CarbonImmutable::now('UTC')->addMinutes(15)]]);
}

it('stores encrypted cached credentials and reuses them until the refresh window', function () {
    $credentials = new PlaneCredentials(h2aStsWithResults([
        h2aStsResult('FIRST', 'plain-secret', 'token-a'),
        h2aStsResult('SECOND', 'plain-secret-2', 'token-b'),
    ]));

    expect($credentials->forRole('capture')->getAccessKeyId())->toBe('FIRST')
        ->and($credentials->forRole('capture')->getAccessKeyId())->toBe('FIRST');
    $raw = Cache::get($credentials->cacheKey('capture'));
    expect($raw)->toBeString()
        ->and($raw)->not->toContain('plain-secret')
        ->and(Crypt::decrypt($raw)['secret_key'])->toBe('plain-secret');

    Cache::put($credentials->cacheKey('capture'), Crypt::encrypt([
        'access_key' => 'STALE',
        'secret_key' => 'stale-secret',
        'token' => 'stale-token',
        'expires_at' => CarbonImmutable::now('UTC')->addSeconds(119)->toJSON(),
    ]), CarbonImmutable::now('UTC')->addSeconds(119));
    expect($credentials->forRole('capture')->getAccessKeyId())->toBe('SECOND');
});

it('keeps capture and control role caches separate and can forget one role', function () {
    $credentials = new PlaneCredentials(h2aStsWithResults([
        h2aStsResult('CAPTURE'),
        h2aStsResult('CONTROL'),
        h2aStsResult('CAPTURE2'),
    ]));

    expect($credentials->forRole('capture')->getAccessKeyId())->toBe('CAPTURE')
        ->and($credentials->forRole('control')->getAccessKeyId())->toBe('CONTROL');
    $credentials->forget('capture');
    expect($credentials->forRole('capture')->getAccessKeyId())->toBe('CAPTURE2')
        ->and($credentials->forRole('control')->getAccessKeyId())->toBe('CONTROL');
});

it('constructs the default STS client with the configured regional endpoint', function () {
    $ref = new ReflectionClass(PlaneCredentials::class);
    $method = $ref->getMethod('client');
    $method->setAccessible(true);
    $client = $method->invoke(new PlaneCredentials());

    expect($client)->toBeInstanceOf(StsClient::class)
        ->and($client->getRegion())->toBe('il-central-1');
});
