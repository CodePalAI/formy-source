<?php

declare(strict_types=1);

use App\Services\Evidence\Plane\HttpEvidencePlane;
use App\Services\Evidence\Plane\PlaneException;
use Carbon\CarbonImmutable;
use GuzzleHttp\Client;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;

beforeEach(function () {
    config([
        'evidence.plane_url' => 'https://plane.example.test/v1',
        'evidence.plane_region' => 'il-central-1',
        'evidence.plane_capture_role_arn' => 'arn:aws:iam::123456789012:role/capture',
        'evidence.plane_control_role_arn' => 'arn:aws:iam::123456789012:role/control',
    ]);
    Cache::flush();
    h2aCacheCredentials('capture', 'CAPTUREKEY');
    h2aCacheCredentials('control', 'CONTROLKEY');
});

function h2aCacheCredentials(string $role, string $accessKey): void
{
    $arn = config("evidence.plane_{$role}_role_arn");
    Cache::put('evidence.plane.credentials.' . $role . '.' . sha1($arn), Crypt::encrypt([
        'access_key' => $accessKey,
        'secret_key' => 'secret',
        'token' => 'token',
        'expires_at' => CarbonImmutable::now('UTC')->addMinutes(10)->toJSON(),
    ]), CarbonImmutable::now('UTC')->addMinutes(8));
}

function h2aHttpPlane(array $queue, array &$history): HttpEvidencePlane
{
    $mock = new MockHandler($queue);
    $stack = HandlerStack::create($mock);
    $stack->push(Middleware::history($history));

    return new HttpEvidencePlane(new Client(['handler' => $stack, 'http_errors' => false]));
}

it('signs capture requests with SigV4 scoped to execute-api in il-central-1', function () {
    $history = [];
    $plane = h2aHttpPlane([new Response(200, [], json_encode(['lease_id' => (string) Illuminate\Support\Str::uuid7(), 'epoch' => 1, 'state' => 'running', 'issued_at' => '2026-09-23T00:00:00.000Z', 'expires_at' => '2026-09-23T00:01:00.000Z']))], $history);
    $plane->lease();

    $authorization = $history[0]['request']->getHeaderLine('Authorization');
    expect($authorization)->toContain('AWS4-HMAC-SHA256')
        ->and($authorization)->toContain('CAPTUREKEY')
        ->and($authorization)->toContain('/il-central-1/execute-api/aws4_request');
});

it('uses the control role for control methods', function () {
    $history = [];
    $plane = h2aHttpPlane([new Response(200, [], json_encode(['state' => 'paused', 'epoch' => 2, 'changed_at' => '2026-09-23T00:00:00.000Z']))], $history);
    $plane->pause(['id' => 'system:test', 'role' => 'system', 'display' => 'test'], 'drill', null);

    expect($history[0]['request']->getHeaderLine('Authorization'))->toContain('CONTROLKEY');
});

it('maps HTTP errors and malformed success responses', function () {
    $history = [];
    expect(fn () => h2aHttpPlane([new Response(403, [], 'forbidden')], $history)->status())->toThrow(PlaneException::class);
    expect(fn () => h2aHttpPlane([new Response(422, [], json_encode(['error' => ['code' => 'not_ready', 'message' => 'wait', 'retryable' => true]]))], $history)->status())->toThrow(PlaneException::class);
    expect(fn () => h2aHttpPlane([new Response(200, [], '{')], $history)->status())->toThrow(PlaneException::class);
    expect(fn () => h2aHttpPlane([new ConnectException('timed out', new Request('GET', 'https://plane.example.test'))], $history)->status())->toThrow(PlaneException::class);
});

it('uploads with the provided presigned headers and no SigV4 signing', function () {
    $history = [];
    $plane = h2aHttpPlane([new Response(200)], $history);
    $plane->upload(['method' => 'PUT', 'url' => 'https://upload.example.test/object', 'headers' => ['x-amz-checksum-sha256' => 'abc', 'content-type' => 'text/plain']], 'bytes');

    $request = $history[0]['request'];
    expect($request->getHeaderLine('x-amz-checksum-sha256'))->toBe('abc')
        ->and($request->getHeaderLine('Authorization'))->toBe('');
});

it('adds the session token header and sets timeout options', function () {
    config(['evidence.processing.plane_timeout_seconds' => 17, 'evidence.lease.request_timeout_seconds' => 3]);
    $history = [];
    $plane = h2aHttpPlane([
        new Response(200, [], json_encode(['lease_id' => (string) Illuminate\Support\Str::uuid7(), 'epoch' => 1, 'state' => 'running', 'issued_at' => '2026-09-23T00:00:00.000Z', 'expires_at' => '2026-09-23T00:01:00.000Z'])),
        new Response(200, [], json_encode(['environment' => 'test', 'state' => 'running', 'epoch' => 1, 'changed_at' => '2026-09-23T00:00:00.000Z', 'reason_code' => null, 'keys' => [], 'inventory' => [], 'checks' => [], 'time' => '2026-09-23T00:00:00.000Z'])),
    ], $history);

    $plane->lease();
    $plane->status();

    expect($history[0]['request']->getHeaderLine('X-Amz-Security-Token'))->toBe('token')
        ->and($history[0]['options']['timeout'])->toBe(3)
        ->and($history[0]['options']['connect_timeout'])->toBe(1)
        ->and($history[0]['options']['allow_redirects'])->toBeFalse()
        ->and($history[1]['options']['timeout'])->toBe(17)
        ->and($history[1]['options']['connect_timeout'])->toBe(3);
});

it('selects control role for every control method and capture role otherwise', function () {
    $history = [];
    $plane = h2aHttpPlane([
        new Response(200, [], json_encode(['state' => 'paused', 'epoch' => 2, 'changed_at' => '2026-09-23T00:00:00.000Z'])),
        new Response(200, [], json_encode(['state' => 'running', 'epoch' => 3])),
        new Response(200, [], json_encode([])),
        new Response(200, [], json_encode(['hold_id' => 'h1'])),
        new Response(200, [], json_encode(['hold_id' => 'h1'])),
        new Response(200, [], json_encode([])),
        new Response(200, [], json_encode(['access_revoked_at' => '2026-09-23T00:00:00.000Z', 'delete_after' => '2026-10-23T00:00:00.000Z'])),
        new Response(200, [], json_encode(['environment' => 'test'])),
    ], $history);
    $actor = ['id' => 'system:test', 'role' => 'system', 'display' => 'test'];

    $plane->pause($actor, 'drill', null);
    $plane->resume($actor, 'change', 'done', []);
    $plane->controlLog();
    $plane->placeHold('h1', ['type' => 'request', 'ref' => (string) Illuminate\Support\Str::uuid7()], 'litigation', $actor);
    $plane->releaseHold('h1', $actor, 'change');
    $plane->holds();
    $plane->requestDeletion((string) Illuminate\Support\Str::uuid7(), $actor, 'customer_deletion');
    $plane->status();

    foreach (range(0, 6) as $index) {
        expect($history[$index]['request']->getHeaderLine('Authorization'))->toContain('CONTROLKEY');
    }
    expect($history[7]['request']->getHeaderLine('Authorization'))->toContain('CAPTUREKEY');
});

it('maps plane error table and redirect responses', function (Response|Throwable $result, string $code, bool $retryable) {
    $history = [];
    try {
        h2aHttpPlane([$result], $history)->status();
        expect(false)->toBeTrue('Expected PlaneException');
    } catch (PlaneException $e) {
        expect($e->errorCode)->toBe($code)
            ->and($e->retryable)->toBe($retryable);
    }
})->with([
    [new Response(500, [], json_encode(['error' => ['code' => 'internal', 'message' => 'bad', 'retryable' => false]])), PlaneException::ERROR_UNAVAILABLE, true],
    [new Response(503, [], 'oops'), PlaneException::ERROR_UNAVAILABLE, true],
    [new Response(423, [], json_encode(['error' => ['code' => 'paused', 'message' => 'paused', 'retryable' => true]])), PlaneException::ERROR_PAUSED, true],
    [new Response(409, [], json_encode(['error' => ['code' => 'stale_epoch', 'message' => 'stale', 'retryable' => true]])), PlaneException::ERROR_STALE_EPOCH, true],
    [new Response(423, [], json_encode(['error' => ['code' => 'deleted', 'message' => 'deleted', 'retryable' => false]])), PlaneException::ERROR_DELETED, false],
    [new Response(400, [], json_encode(['error' => ['code' => 'invalid_request', 'message' => 'bad', 'retryable' => false]])), PlaneException::ERROR_INVALID_REQUEST, false],
    [new ConnectException('connection refused', new Request('GET', 'https://plane.example.test')), PlaneException::ERROR_UNAVAILABLE, true],
    [new ConnectException('cURL error 28: Operation timed out', new Request('GET', 'https://plane.example.test')), PlaneException::ERROR_TIMEOUT, true],
    [new Response(200, [], '{'), 'invalid_response', false],
    [new Response(302, ['Location' => 'https://elsewhere.test'], ''), 'invalid_response', false],
]);

it('treats missing required fields as invalid_response and refuses non-https upload URLs', function () {
    $history = [];
    expect(fn () => h2aHttpPlane([new Response(200, [], json_encode(['decision_id' => 'd']))], $history)->publishCompletion((string) Illuminate\Support\Str::uuid7(), (string) Illuminate\Support\Str::uuid7(), 1, '{}'))
        ->toThrow(PlaneException::class);
    expect(fn () => h2aHttpPlane([], $history)->upload(['method' => 'PUT', 'url' => 'http://upload.example.test/object', 'headers' => []], 'bytes'))
        ->toThrow(PlaneException::class);
});

it('refreshes credentials once on expired token 403 and then fails a second 403', function () {
    Cache::flush();
    config(['evidence.plane_sts_region' => 'us-east-1']);
    $stsMock = new Aws\MockHandler([
        new Aws\Result(['Credentials' => ['AccessKeyId' => 'OLDKEY', 'SecretAccessKey' => 'oldsecret', 'SessionToken' => 'oldtoken', 'Expiration' => CarbonImmutable::now('UTC')->addMinutes(15)]]),
        new Aws\Result(['Credentials' => ['AccessKeyId' => 'NEWKEY', 'SecretAccessKey' => 'newsecret', 'SessionToken' => 'newtoken', 'Expiration' => CarbonImmutable::now('UTC')->addMinutes(15)]]),
    ]);
    $sts = new Aws\Sts\StsClient(['version' => '2011-06-15', 'region' => 'us-east-1', 'handler' => $stsMock, 'credentials' => false]);
    $history = [];
    $mock = new MockHandler([
        new Response(403, ['x-amzn-ErrorType' => 'ExpiredTokenException'], json_encode(['message' => 'ExpiredTokenException'])),
        new Response(200, [], json_encode(['environment' => 'test'])),
    ]);
    $stack = HandlerStack::create($mock);
    $stack->push(Middleware::history($history));

    $plane = new HttpEvidencePlane(new Client(['handler' => $stack, 'http_errors' => false]), new App\Services\Evidence\Plane\Http\PlaneCredentials($sts));
    expect($plane->status()['environment'])->toBe('test')
        ->and($history)->toHaveCount(2)
        ->and($history[0]['request']->getHeaderLine('Authorization'))->toContain('OLDKEY')
        ->and($history[1]['request']->getHeaderLine('Authorization'))->toContain('NEWKEY');

    Cache::flush();
    $stsMock2 = new Aws\MockHandler([
        new Aws\Result(['Credentials' => ['AccessKeyId' => 'AKEY', 'SecretAccessKey' => 'secret', 'SessionToken' => 'token', 'Expiration' => CarbonImmutable::now('UTC')->addMinutes(15)]]),
        new Aws\Result(['Credentials' => ['AccessKeyId' => 'BKEY', 'SecretAccessKey' => 'secret', 'SessionToken' => 'token', 'Expiration' => CarbonImmutable::now('UTC')->addMinutes(15)]]),
    ]);
    $sts2 = new Aws\Sts\StsClient(['version' => '2011-06-15', 'region' => 'us-east-1', 'handler' => $stsMock2, 'credentials' => false]);
    $history2 = [];
    $mock2 = new MockHandler([
        new Response(403, [], json_encode(['message' => 'UnrecognizedClientException'])),
        new Response(403, [], json_encode(['message' => 'UnrecognizedClientException'])),
    ]);
    $stack2 = HandlerStack::create($mock2);
    $stack2->push(Middleware::history($history2));
    expect(fn () => (new HttpEvidencePlane(new Client(['handler' => $stack2, 'http_errors' => false]), new App\Services\Evidence\Plane\Http\PlaneCredentials($sts2)))->status())
        ->toThrow(PlaneException::class)
        ->and($history2)->toHaveCount(2);
});
