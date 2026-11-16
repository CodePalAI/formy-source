<?php

use App\Models\Morning\MorningConnection;
use App\Service\Morning\MorningApiException;
use App\Service\Morning\MorningClient;
use App\Service\Morning\MorningOutcome;
use App\Service\Morning\MorningTokenProvider;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/*
|--------------------------------------------------------------------------
| Morning API boundary
|--------------------------------------------------------------------------
|
| The one rule these tests exist to protect: an ambiguous *document create*
| must never be classified as retryable. Morning has no idempotency key, so a
| retry after an unknown outcome risks a second tax document that nobody can
| delete.
|
*/

beforeEach(function () {
    config(['morning.enabled' => true]);
});

function morningConnection(array $attributes = []): MorningConnection
{
    return MorningConnection::factory()->verified()->create($attributes + [
        'api_key_id' => 'test-key-id',
        'api_key_secret' => 'test-secret',
    ]);
}

function fakeToken(string $token = 'token-abc'): void
{
    Http::fake([
        'api.sandbox.morning.dev/idp/v1/oauth/token' => Http::response(morningTokenBody($token)),
    ]);
}

it('exchanges credentials for a token and caches it per credential version', function () {
    $connection = morningConnection();
    fakeToken();

    $provider = new MorningTokenProvider();

    expect($provider->token($connection))->toBe('token-abc')
        ->and($provider->token($connection))->toBe('token-abc');

    Http::assertSentCount(1);

    // The secret must travel to the provider but never into the cache key.
    expect($provider->cacheKey($connection))->toBe("morning:token:{$connection->id}:1")
        ->and(Cache::get($provider->cacheKey($connection)))->toBe('token-abc');
});

it('never serves a token minted under another credential version', function () {
    $connection = morningConnection();
    Http::fake([
        '*/oauth/token' => Http::sequence()
            ->push(morningTokenBody('first-token'))
            ->push(morningTokenBody('second-token')),
    ]);

    $provider = new MorningTokenProvider();
    expect($provider->token($connection))->toBe('first-token');

    // Nothing replaces a key in place today — a reconnect makes a new
    // connection — but the cache key carries the version so that anything
    // that ever does takes effect immediately.
    $connection->forceFill(['api_key_id' => 'new-id', 'api_key_secret' => 'new-secret', 'credential_version' => 2])->save();
    $connection->refresh();

    expect($provider->token($connection))->toBe('second-token');
});

it('answers a forced refresh only from Morning, even when a token reappears in the cache', function () {
    // A forced refresh — "check again", the request pre-check, the daily
    // reconciliation — asks whether the key still works. A store whose forget
    // leaves the value behind stands in for another request putting its
    // token back between the forget and a read.
    Cache::extend('morning-sticky', function () {
        return Cache::repository(new class () extends Illuminate\Cache\ArrayStore {
            public function forget($key)
            {
                return true;
            }
        });
    });
    config(['cache.stores.morning-sticky' => ['driver' => 'morning-sticky'], 'cache.default' => 'morning-sticky']);

    $connection = morningConnection();
    $provider = new MorningTokenProvider();
    Cache::put($provider->cacheKey($connection), 'cached-token', 3000);
    Http::fake(['*/oauth/token' => Http::response(morningTokenBody('fresh-token'))]);

    expect($provider->token($connection, forceRefresh: true))->toBe('fresh-token');
    Http::assertSentCount(1);

    // An ordinary call still reuses whatever the cache holds.
    expect($provider->token($connection))->toBe('fresh-token');
    Http::assertSentCount(1);
});

it('classifies bad credentials as a definitive failure', function () {
    $connection = morningConnection();
    Http::fake([
        'api.sandbox.morning.dev/idp/v1/oauth/token' => Http::response(['error' => 'invalid_client', 'error_description' => 'nope'], 401),
    ]);

    try {
        (new MorningTokenProvider())->token($connection);
        $this->fail('Expected a token failure.');
    } catch (MorningApiException $e) {
        expect($e->outcome)->toBe(MorningOutcome::FAILED_SAFE)
            ->and($e->errorCode)->toBe('partner_cancelled')
            ->and($e->isRetryable())->toBeFalse();
    }
});

it('classifies an unreachable token endpoint as retryable', function () {
    $connection = morningConnection();
    Http::fake(fn () => throw new ConnectionException('timed out'));

    try {
        (new MorningTokenProvider())->token($connection);
        $this->fail('Expected a token failure.');
    } catch (MorningApiException $e) {
        // Token exchange creates nothing, so this is unambiguously safe.
        expect($e->outcome)->toBe(MorningOutcome::RETRYABLE)
            ->and($e->errorCode)->toBe('token_transport_failure');
    }
});

it('never caches a token it could not read', function () {
    $connection = morningConnection();
    Http::fake([
        'api.sandbox.morning.dev/idp/v1/oauth/token' => Http::response(['unexpected' => true]),
    ]);

    $provider = new MorningTokenProvider();

    expect(fn () => $provider->token($connection))->toThrow(MorningApiException::class);
    expect(Cache::get($provider->cacheKey($connection)))->toBeNull();
});

it('sends the bearer token and returns the decoded body', function () {
    $connection = morningConnection();
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('token-abc')),
        '*/clients/search' => Http::response(['items' => [['id' => 'c1']]]),
    ]);

    $result = (new MorningClient())->postSafe($connection, 'clients/search', ['email' => 'a@b.com']);

    expect($result)->toBe(['items' => [['id' => 'c1']]]);

    Http::assertSent(fn ($request) => str_contains($request->url(), '/clients/search')
        && $request->hasHeader('Authorization', 'Bearer token-abc'));
});

it('re-mints the token once when the provider rejects a stale one', function () {
    $connection = morningConnection();

    $tokenResponses = Http::sequence()
        ->push(morningTokenBody('stale-token'))
        ->push(morningTokenBody('fresh-token'));
    $callResponses = Http::sequence()
        ->push(['errorMessage' => 'expired'], 401)
        ->push(['items' => []]);

    Http::fake([
        '*/oauth/token' => $tokenResponses,
        '*/clients/search' => $callResponses,
    ]);

    // A 401 proves the request was not processed, so re-authenticating and
    // retrying is safe even though the call itself is a POST.
    expect((new MorningClient())->postSafe($connection, 'clients/search', []))->toBe(['items' => []]);

    Http::assertSentCount(4);
});

it('gives up after one re-authentication rather than looping', function () {
    $connection = morningConnection();
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('token-abc')),
        '*/clients/search' => Http::response(['error' => 'invalid_client', 'error_description' => 'nope'], 401),
    ]);

    expect(fn () => (new MorningClient())->postSafe($connection, 'clients/search', []))
        ->toThrow(MorningApiException::class);

    // token, call, token (refresh), call — and stop.
    Http::assertSentCount(4);
});

it('treats a 4xx on a read as a definitive rejection carrying the provider message', function () {
    $connection = morningConnection();
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('token-abc')),
        '*/clients/search' => Http::response(['errorCode' => 1010, 'errorMessage' => 'Client already exists'], 422),
    ]);

    try {
        (new MorningClient())->postSafe($connection, 'clients/search', []);
        $this->fail('Expected a rejection.');
    } catch (MorningApiException $e) {
        expect($e->outcome)->toBe(MorningOutcome::FAILED_SAFE)
            ->and($e->errorCode)->toBe('rejected')
            ->and($e->getMessage())->toBe('Client already exists')
            ->and($e->context['provider_code'])->toBe('1010');
    }
});

it('treats rate limiting as retryable even on a document create', function () {
    $connection = morningConnection();
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('token-abc')),
        '*/documents' => Http::response([], 429, ['Retry-After' => '30']),
    ]);

    try {
        (new MorningClient())->postCreatingDocument($connection, 'documents', ['type' => 305]);
        $this->fail('Expected a rate-limit failure.');
    } catch (MorningApiException $e) {
        // 429 is the one status that positively means "not processed".
        expect($e->outcome)->toBe(MorningOutcome::RETRYABLE)
            ->and($e->context['retry_after'])->toBe('30');
    }
});

it('treats a 5xx on a read as retryable', function () {
    $connection = morningConnection();
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('token-abc')),
        '*/clients/search' => Http::response([], 503),
    ]);

    try {
        (new MorningClient())->postSafe($connection, 'clients/search', []);
        $this->fail('Expected a server error.');
    } catch (MorningApiException $e) {
        expect($e->outcome)->toBe(MorningOutcome::RETRYABLE)
            ->and($e->errorCode)->toBe('server_error');
    }
});

it('treats a 5xx on a document create as UNCERTAIN, never retryable', function () {
    $connection = morningConnection();
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('token-abc')),
        '*/documents' => Http::response([], 500),
    ]);

    try {
        (new MorningClient())->postCreatingDocument($connection, 'documents', ['type' => 305]);
        $this->fail('Expected an uncertain outcome.');
    } catch (MorningApiException $e) {
        expect($e->outcome)->toBe(MorningOutcome::UNCERTAIN)
            ->and($e->errorCode)->toBe('server_error_after_send')
            ->and($e->isRetryable())->toBeFalse()
            ->and($e->needsReconciliation())->toBeTrue();
    }
});

it('treats a timeout on a document create as UNCERTAIN, never retryable', function () {
    $connection = morningConnection();
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('token-abc')),
        '*/documents' => fn () => throw new ConnectionException('timed out'),
    ]);

    try {
        (new MorningClient())->postCreatingDocument($connection, 'documents', ['type' => 305]);
        $this->fail('Expected an uncertain outcome.');
    } catch (MorningApiException $e) {
        // The request may have been fully delivered before the socket died.
        expect($e->outcome)->toBe(MorningOutcome::UNCERTAIN)
            ->and($e->errorCode)->toBe('transport_failure_after_send');
    }
});

it('treats an unreadable 2xx on a document create as UNCERTAIN', function () {
    $connection = morningConnection();
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('token-abc')),
        '*/documents' => Http::response('<html>maintenance</html>', 200),
    ]);

    try {
        (new MorningClient())->postCreatingDocument($connection, 'documents', ['type' => 305]);
        $this->fail('Expected an uncertain outcome.');
    } catch (MorningApiException $e) {
        // Most likely the document exists and we simply cannot read its id.
        expect($e->outcome)->toBe(MorningOutcome::UNCERTAIN)
            ->and($e->errorCode)->toBe('malformed_success_response');
    }
});

it('treats a 4xx on a document create as definitively safe', function () {
    $connection = morningConnection();
    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('token-abc')),
        '*/documents' => Http::response(['errorMessage' => 'Invalid VAT type'], 422),
    ]);

    try {
        (new MorningClient())->postCreatingDocument($connection, 'documents', ['type' => 305]);
        $this->fail('Expected a rejection.');
    } catch (MorningApiException $e) {
        // Morning parsed the request and refused it: nothing was created.
        expect($e->outcome)->toBe(MorningOutcome::FAILED_SAFE);
    }
});

it('refuses to call an unknown environment', function () {
    $connection = MorningConnection::factory()->create(['environment' => 'staging']);

    try {
        (new MorningClient())->get($connection, 'clients');
        $this->fail('Expected an environment failure.');
    } catch (MorningApiException $e) {
        expect($e->errorCode)->toBe('unknown_environment')
            ->and($e->outcome)->toBe(MorningOutcome::FAILED_SAFE);
    }

    Http::assertNothingSent();
});

it('routes production connections to the production host', function () {
    $connection = morningConnection(['environment' => MorningConnection::ENVIRONMENT_PRODUCTION]);
    Http::fake([
        '*' => Http::response(morningTokenBody('token-abc') + ['items' => []]),
    ]);

    (new MorningClient())->get($connection, 'clients');

    Http::assertSent(fn ($request) => str_starts_with($request->url(), 'https://api.greeninvoice.co.il/api/v1'));
    Http::assertNotSent(fn ($request) => str_contains($request->url(), 'sandbox'));
});

it('keeps credentials and customer data out of failure logs', function () {
    $connection = morningConnection();
    $logged = [];

    Illuminate\Support\Facades\Log::listen(function ($message) use (&$logged) {
        $logged[] = json_encode([$message->message, $message->context]);
    });

    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('token-abc')),
        '*/documents' => Http::response([], 500),
    ]);

    try {
        (new MorningClient())->postCreatingDocument($connection, 'documents', [
            'client' => ['emails' => ['customer@example.com'], 'name' => 'Customer Name'],
        ]);
    } catch (MorningApiException) {
        // expected
    }

    $all = implode("\n", $logged);

    expect($all)->not->toBeEmpty()
        ->and($all)->not->toContain('test-secret')
        ->and($all)->not->toContain('token-abc')
        ->and($all)->not->toContain('customer@example.com')
        ->and($all)->toContain('morning.document.uncertain');
});
