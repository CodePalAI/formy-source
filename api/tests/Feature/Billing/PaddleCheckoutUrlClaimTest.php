<?php

use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/*
 * The Paddle account is shared with other products, so every Formy transaction
 * has to claim a formy.co.il checkout URL of its own or it inherits the shared
 * (unset) account default — which breaks Paddle's abandoned-checkout recovery
 * and every payment link we hand out.
 *
 * Three events claim the same transaction (`transaction.created`,
 * `transaction.ready`, `transaction.updated`) and Paddle delivers them
 * concurrently, so the claim regularly loses a race against Paddle's own write
 * and comes back `Concurrent modification of entity txn_…` (Sentry
 * FORMY-PHP-2GF). That is transient, so the claim retries rather than
 * abandoning the transaction.
 */

function claimSignature(string $body, string $secret, int $timestamp): string
{
    return 'ts=' . $timestamp . ';h1=' . hash_hmac('sha256', "{$timestamp}:{$body}", $secret);
}

function postTransactionCreated(string $transactionId = 'txn_claimed'): Illuminate\Testing\TestResponse
{
    $body = json_encode([
        'event_id' => 'evt_' . $transactionId,
        'event_type' => 'transaction.created',
        'data' => [
            'id' => $transactionId,
            'status' => 'ready',
            'custom_data' => ['app' => 'formy'],
            'checkout' => ['url' => 'https://shared-default.example/checkout'],
        ],
    ]);

    return test()->call(
        'POST',
        '/paddle/webhook',
        [],
        [],
        [],
        [
            'HTTP_PADDLE_SIGNATURE' => claimSignature($body, 'pdl_ntfset_testsecret', time()),
            'CONTENT_TYPE' => 'application/json',
        ],
        $body
    );
}

function concurrentModificationBody(string $transactionId): array
{
    return [
        'error' => [
            'type' => 'request_error',
            'code' => 'concurrent_modification',
            'detail' => "Concurrent modification of entity {$transactionId}.",
        ],
    ];
}

function patchAttempts(string $transactionId): int
{
    return Http::recorded(
        fn ($request) => $request->method() === 'PATCH'
            && str_contains($request->url(), "transactions/{$transactionId}")
    )->count();
}

beforeEach(function () {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_testsecret');
    Config::set('cashier.api_key', 'pdl_test_apikey');
    Config::set('app.front_url', 'https://formy.co.il');
});

it('retries the checkout URL claim when Paddle reports a concurrent modification', function () {
    Http::fake([
        'api.paddle.com/*' => Http::sequence()
            ->push(concurrentModificationBody('txn_claimed'), 409)
            ->push(['data' => ['id' => 'txn_claimed']], 200),
    ]);

    postTransactionCreated()->assertOk();

    // Two calls: the losing write, then the one that actually stamps our URL.
    expect(patchAttempts('txn_claimed'))->toBe(2);
});

it('gives up after a bounded number of conflicts rather than stalling the webhook', function () {
    Http::fake([
        'api.paddle.com/*' => Http::response(concurrentModificationBody('txn_busy'), 409),
    ]);

    // Never fails the webhook: Paddle would retry the whole event, and a
    // missing payment link is not worth re-running every other handler.
    postTransactionCreated('txn_busy')->assertOk();

    expect(patchAttempts('txn_busy'))->toBe(3);
});

it('does not retry a failure that will fail again', function () {
    Http::fake([
        'api.paddle.com/*' => Http::response([
            'error' => [
                'type' => 'request_error',
                'code' => 'forbidden',
                'detail' => "You aren't permitted to perform this request.",
            ],
        ], 403),
    ]);

    postTransactionCreated('txn_forbidden')->assertOk();

    expect(patchAttempts('txn_forbidden'))->toBe(1);
});
it('does not mistake a gateway failure for a successful claim', function () {
    // Cashier only throws on a JSON `error` body, so a 502 from anything in
    // front of Paddle used to return like a success: the transaction kept the
    // shared payment link and nothing was ever reported.
    Http::fake([
        'api.paddle.com/*' => Http::response('<html>Bad gateway</html>', 502),
    ]);

    Log::spy();

    postTransactionCreated('txn_gateway')->assertOk();

    Log::shouldHaveReceived('warning')
        ->withArgs(fn ($message) => $message === 'Paddle transaction checkout URL claim failed')
        ->once();
});

it('treats a transaction finalised before the claim landed as nothing to claim', function () {
    // Sentry FORMY-PHP-58: the event said `ready`, but the transaction was
    // paid or billed before our PATCH arrived. Paddle will never accept the
    // write, and a finalised transaction needs no payment link of ours.
    Http::fake([
        'api.paddle.com/*' => Http::response([
            'error' => [
                'type' => 'request_error',
                'code' => 'transaction_immutable',
                'detail' => 'Cannot update immutable transaction',
            ],
        ], 400),
    ]);

    Log::spy();

    postTransactionCreated('txn_finalised')->assertOk();

    expect(patchAttempts('txn_finalised'))->toBe(1);
    Log::shouldHaveReceived('info')
        ->withArgs(fn ($message, $context = []) => str_starts_with($message, 'Paddle transaction finalised before its checkout URL claim')
            && ($context['transaction_id'] ?? null) === 'txn_finalised')
        ->once();
    // PaddleFailureReporter logs this line right before it reports to Sentry.
    Log::shouldNotHaveReceived('warning', ['Paddle API call failed', Mockery::any()]);
    Log::shouldNotHaveReceived('warning', ['Paddle transaction checkout URL claim failed', Mockery::any()]);
});

it('still reports a claim failure that is not a finalised transaction', function () {
    Http::fake([
        'api.paddle.com/*' => Http::response([
            'error' => [
                'type' => 'api_error',
                'code' => 'internal_error',
                'detail' => 'An internal error occurred.',
            ],
        ], 500),
    ]);

    Log::spy();

    postTransactionCreated('txn_broken')->assertOk();

    Log::shouldHaveReceived('warning')
        ->withArgs(fn ($message, $context = []) => $message === 'Paddle API call failed'
            && ($context['operation'] ?? null) === 'webhook.claim_checkout_url'
            && ($context['paddle_error_code'] ?? null) === 'internal_error')
        ->once();
    Log::shouldNotHaveReceived('info', [Mockery::pattern('/^Paddle transaction finalised/'), Mockery::any()]);
});
