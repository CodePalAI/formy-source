<?php

use App\Models\Morning\MorningConnection;
use App\Service\Morning\MorningClientSynchronizer;
use App\Service\Morning\MorningCurrencyService;
use App\Service\Morning\MorningTokenProvider;
use Illuminate\Support\Facades\Http;

/*
|--------------------------------------------------------------------------
| Wire contract
|--------------------------------------------------------------------------
|
| Every assertion here is a fact from Morning's published API description, not
| a fact about our own code. They exist because the first version of this
| integration was written against assumed shapes and tested against fakes of
| those same assumptions — so the suite was fully green while nothing would
| have worked against the real provider.
|
| A test in this file failing means Formy and Morning disagree about the wire,
| which is the one class of bug this integration cannot detect at runtime
| without issuing a wrong document.
*/

function morningContractConnection(array $attributes = []): MorningConnection
{
    return MorningConnection::factory()->create(array_merge([
        'api_key_id' => 'key-id',
        'api_key_secret' => 'key-secret',
    ], $attributes));
}

// --- authentication ------------------------------------------------------

it('authenticates with OAuth 2.0 client credentials, not an ad-hoc key post', function () {
    $connection = morningContractConnection();
    Http::fake(['*/oauth/token' => Http::response(morningTokenBody('tok'))]);

    expect((new MorningTokenProvider())->token($connection))->toBe('tok');

    Http::assertSent(function ($request) {
        $body = json_decode($request->body(), true);

        return str_contains($request->url(), '/idp/v1/oauth/token')
            && $body['grant_type'] === 'client_credentials'
            && $body['client_id'] === 'key-id'
            && $body['client_secret'] === 'key-secret'
            // The pre-OAuth shape. Sending it got a 401 and nothing else.
            && !array_key_exists('id', $body)
            && !array_key_exists('secret', $body);
    });
});

it('reaches the IdP host, which is not the resource API host', function () {
    // Morning serves authentication and documents from different apexes, so a
    // single base URL cannot address both.
    $sandbox = config('morning.environments.sandbox');
    $production = config('morning.environments.production');

    expect(parse_url($sandbox['token_url'], PHP_URL_HOST))
        ->not->toBe(parse_url($sandbox['base_url'], PHP_URL_HOST))
        ->and(parse_url($production['token_url'], PHP_URL_HOST))
        ->not->toBe(parse_url($production['base_url'], PHP_URL_HOST))
        ->and($sandbox['token_url'])->toEndWith('/idp/v1/oauth/token')
        ->and($production['token_url'])->toEndWith('/idp/v1/oauth/token');
});

it('caches a token no longer than the provider says it lives', function () {
    $connection = morningContractConnection();

    // `expiresAt` is a Unix timestamp, and this one is far shorter than the
    // configured ceiling — the ceiling must not win.
    Http::fake(['*/oauth/token' => Http::response(morningTokenBody('tok', time() + 180))]);

    $provider = new MorningTokenProvider();
    $provider->token($connection);

    // Move to just inside the provider's expiry: the cached token still serves.
    $this->travel(100)->seconds();
    $provider->token($connection);
    Http::assertSentCount(1);

    // And past it: the cache must not outlive the token, or every subsequent
    // call 401s in the middle of a document create.
    $this->travel(100)->seconds();
    $provider->token($connection);
    Http::assertSentCount(2);
});

it('treats every OAuth credential error as something retrying cannot fix', function ($status, $error) {
    $connection = morningContractConnection();
    Http::fake(['*/oauth/token' => Http::response(['error' => $error], $status)]);

    try {
        (new MorningTokenProvider())->token($connection);
        $this->fail('Expected a token failure.');
    } catch (App\Service\Morning\MorningApiException $e) {
        expect($e->isRetryable())->toBeFalse()
            // The specific error is what tells an admin which call to make:
            // a revoked key and a lapsed subscription need different ones.
            ->and($e->context['provider_error'])->toBe($error);
    }
})->with([
    'revoked or unrecognised key' => [401, 'invalid_client'],
    'privilege expired or pending' => [400, 'invalid_grant'],
    'no subscription with API access' => [400, 'unauthorized_client'],
    'malformed request' => [400, 'invalid_request'],
]);

it('sends a customer without an active subscription to Morning billing, not to reconnect', function () {
    app()->setLocale('he');

    // `unauthorized_client`: no active subscription. Connecting again cannot
    // help; renewing at Morning and checking again does.
    $connection = morningContractConnection();
    Http::fake(['*/oauth/token' => Http::response(['error' => 'unauthorized_client'], 400)]);

    try {
        (new MorningTokenProvider())->token($connection);
        $this->fail('Expected a token failure.');
    } catch (App\Service\Morning\MorningApiException $e) {
        expect($e->errorCode)->toBe('subscription_inactive')
            ->and($e->getMessage())->toContain('בדיקה מחדש')
            ->and($e->getMessage())->not->toContain('Best')
            ->and($e->getMessage())->not->toContain('API');
    }
});

it('sends a customer whose connection lapsed to reconnect, not to their subscription', function () {
    app()->setLocale('he');

    // `invalid_grant`: the key Morning issued to Formy is expired, revoked or
    // pending. The subscription is fine; a new approval is the fix.
    $connection = morningContractConnection();
    Http::fake(['*/oauth/token' => Http::response(['error' => 'invalid_grant'], 400)]);

    try {
        (new MorningTokenProvider())->token($connection);
        $this->fail('Expected a token failure.');
    } catch (App\Service\Morning\MorningApiException $e) {
        expect($e->errorCode)->toBe('partner_inactive')
            ->and($e->getMessage())->toContain('חברו מחדש')
            ->and($e->getMessage())->not->toContain('API');
    }
});

it('reads an unrecognised key as a connection cancelled in Morning', function () {
    app()->setLocale('he');

    // `invalid_client` is what removing Formy inside Morning looks like from
    // here: the key Formy holds is gone.
    $connection = morningContractConnection();
    Http::fake(['*/oauth/token' => Http::response(['error' => 'invalid_client'], 401)]);

    try {
        (new MorningTokenProvider())->token($connection);
        $this->fail('Expected a token failure.');
    } catch (App\Service\Morning\MorningApiException $e) {
        expect($e->errorCode)->toBe('partner_cancelled')
            ->and($e->getMessage())->toContain('בוטל');
    }
});

it('keeps the vague line for rejections a customer cannot act on', function () {
    $connection = morningContractConnection();

    // A malformed body is our bug. Inventing an instruction for it would send
    // someone to Morning to fix something that is wrong in our own request.
    Http::fake(['*/oauth/token' => Http::response(['error' => 'invalid_request'], 400)]);

    try {
        (new MorningTokenProvider())->token($connection);
        $this->fail('Expected a token failure.');
    } catch (App\Service\Morning\MorningApiException $e) {
        expect($e->errorCode)->toBe('token_rejected')
            // Still diagnosable: the provider's own code survives in context.
            ->and($e->context['provider_error'])->toBe('invalid_request');
    }
});

// --- currency feed -------------------------------------------------------

it('reads the currency feed as the list of records it actually is', function () {
    // The feed is a JSON array of per-currency records. It was read as an
    // object with a top-level `rates` map, which does not exist — so the
    // supported-currency list was permanently null and the guard that refuses
    // to guess rejected every currency, blocking every document.
    Http::fake(['*currency-exchange*' => Http::response([
        ['base' => 'ILS', 'code' => 'ILS', 'rates' => ['spot' => ['rate' => 1]]],
        ['base' => 'ILS', 'code' => 'usd', 'rates' => ['spot' => ['rate' => 0.27]]],
        ['base' => 'ILS', 'code' => 'EUR', 'rates' => ['spot' => ['rate' => 0.25]]],
    ])]);

    $service = new MorningCurrencyService();

    expect($service->supported())->toBe(['EUR', 'ILS', 'USD'])
        ->and($service->isSupported('USD'))->toBeTrue();
});

it('still refuses to guess when the feed is unreadable', function () {
    Http::fake(['*currency-exchange*' => Http::response(['rates' => ['USD' => 0.27]])]);

    // The old shape must not accidentally work: a document issued in an
    // unverified currency is a permanent, filed accounting error.
    expect((new MorningCurrencyService())->supported())->toBeNull();
});

// --- clients -------------------------------------------------------------

it('filters a client search on the email field the API defines', function () {
    $connection = morningContractConnection(['status' => MorningConnection::STATUS_VERIFIED]);

    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('tok')),
        '*/clients/search' => Http::response(['items' => []]),
        '*/clients' => Http::response(['id' => 'c1']),
    ]);

    app(MorningClientSynchronizer::class)->resolve($connection, [
        'name' => 'Buyer',
        'emails' => ['buyer@example.com'],
    ]);

    Http::assertSent(function ($request) {
        if (!str_contains($request->url(), '/clients/search')) {
            return true;
        }

        $body = json_decode($request->body(), true);

        // `search` is not a field on this request. Sending it was ignored, so
        // the search returned the first page of every client and an existing
        // client was simply never found past that page.
        return ($body['email'] ?? null) === 'buyer@example.com'
            && !array_key_exists('search', $body);
    });
});

// --- Partners API (connecting by approval) -----------------------------------

it('asks Morning for approval with exactly {email, url} and the partner code as Basic auth', function () {
    morningPartnerConfigure();
    Http::fake(['*/partners/users/connection' => Http::response('', 200)]);

    $response = (new App\Service\Morning\Partner\MorningPartnerClient())
        ->requestConnection('sandbox', 'owner@example.com', 'https://formy.test/api/morning/partner/callback/abc');

    expect($response->outcome)->toBe(App\Service\Morning\Partner\MorningPartnerRequestOutcome::SENT);

    Http::assertSent(function ($request) {
        return $request->method() === 'POST'
            && $request->url() === 'https://sandbox.d.greeninvoice.co.il/api/v1/partners/users/connection'
            && $request->header('Authorization')[0] === 'Basic ' . morningPartnerCode('sandbox')
            && json_decode($request->body(), true) === [
                'email' => 'owner@example.com',
                'url' => 'https://formy.test/api/morning/partner/callback/abc',
            ];
    });
});

it('reads the connected-users list as [{id, email}]', function () {
    morningPartnerConfigure();
    Http::fake(['*/partners/users' => Http::response([
        ['id' => 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4', 'email' => 'User@Example.com'],
        'not a user',
    ])]);

    expect((new App\Service\Morning\Partner\MorningPartnerClient())->connectedUsers('production'))
        ->toBe([['id' => 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4', 'email' => 'user@example.com']]);

    Http::assertSent(fn ($request) => $request->method() === 'GET'
        && $request->url() === 'https://api.greeninvoice.co.il/api/v1/partners/users');
});

it('removes a user by email in the query string', function () {
    morningPartnerConfigure();
    Http::fake(['*/partners/users/connection*' => Http::response('', 200)]);

    expect((new App\Service\Morning\Partner\MorningPartnerClient())->disconnect('production', 'user+tag@example.com'))
        ->toBe(MorningConnection::PROVIDER_DISCONNECT_DONE);

    Http::assertSent(fn ($request) => $request->method() === 'DELETE'
        && $request->url() === 'https://api.greeninvoice.co.il/api/v1/partners/users/connection?email=user%2Btag%40example.com');
});

it('signs callbacks as Base64 HMAC-SHA256 of the raw body, keyed with the code string', function () {
    $code = morningPartnerCode('sandbox');
    $raw = '{"id":"a1","email":"owner@example.com","key":{"id":"k","secret":"s"}}';

    expect(App\Service\Morning\Partner\MorningPartnerSignature::check($raw, base64_encode(hash_hmac('sha256', $raw, $code, true)), $code))
        ->toBe(App\Service\Morning\Partner\MorningPartnerSignature::VALID)
        ->and(App\Service\Morning\Partner\MorningPartnerSignature::check($raw, base64_encode(hash_hmac('sha256', $raw, base64_decode($code), true)), $code))
        ->toBe(App\Service\Morning\Partner\MorningPartnerSignature::MISMATCH)
        ->and(App\Service\Morning\Partner\MorningPartnerSignature::check($raw, hash_hmac('sha256', $raw, $code), $code))
        ->toBe(App\Service\Morning\Partner\MorningPartnerSignature::MALFORMED)
        ->and(App\Service\Morning\Partner\MorningPartnerSignature::check($raw, null, $code))
        ->toBe(App\Service\Morning\Partner\MorningPartnerSignature::MISSING);
});
