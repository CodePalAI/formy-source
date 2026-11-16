<?php

use Illuminate\Support\Facades\Http;

/*
|--------------------------------------------------------------------------
| Paddle transaction checkout payment links
|--------------------------------------------------------------------------
|
| The Paddle account is shared with sibling products, so the account-wide
| "Default payment link" cannot point at formy.co.il. Every Formy transaction
| therefore has to claim its own checkout URL, otherwise Paddle's abandoned
| checkout recovery emails and transaction payment links send customers to
| someone else's app (or, when the shared default is unset, to a broken URL).
|
| This is not cosmetic: a real subscriber opened the annual checkout twice,
| failed on PayPal, received no usable recovery link, and ended up buying the
| monthly plan instead.
|
*/

function paddleTransactionPayload(array $data = [], string $eventType = 'transaction.created'): array
{
    return [
        'event_type' => $eventType,
        'data' => array_merge([
            'id' => 'txn_formytest0000000000000001',
            'status' => 'ready',
            'customer_id' => 'ctm_formytest000000000000001',
            'custom_data' => ['app' => 'formy', 'plan' => 'yearly', 'plan_family' => 'lite'],
            'items' => [[
                'quantity' => 1,
                'price' => ['id' => 'pri_test', 'product_id' => 'prod_test'],
            ]],
        ], $data),
    ];
}

beforeEach(function () {
    config()->set('app.front_url', 'https://formy.co.il');
    config()->set('cashier.webhook_secret', null);
    Http::fake([
        'api.paddle.com/*' => Http::response(['data' => []], 200),
    ]);
});

it('claims a Formy checkout URL on a new unpaid transaction', function () {
    $this->postJson(route('cashier.webhook'), paddleTransactionPayload())->assertOk();

    Http::assertSent(function ($request) {
        return $request->method() === 'PATCH'
            && str_contains($request->url(), 'transactions/txn_formytest0000000000000001')
            && $request['checkout']['url'] === 'https://formy.co.il/redirect/checkout';
    });
});

it('also claims transactions Paddle marks ready', function () {
    $this->postJson(
        route('cashier.webhook'),
        paddleTransactionPayload([], 'transaction.ready')
    )->assertOk();

    Http::assertSent(fn ($request) => $request->method() === 'PATCH');
});

it('claims on transaction.updated, the event production is subscribed to', function () {
    $this->postJson(
        route('cashier.webhook'),
        paddleTransactionPayload([], 'transaction.updated')
    )->assertOk();

    Http::assertSent(fn ($request) => $request->method() === 'PATCH');
});

it('leaves a sibling product\'s transaction alone', function () {
    $this->postJson(route('cashier.webhook'), paddleTransactionPayload([
        'custom_data' => ['app' => 'codepal'],
        'items' => [[
            'quantity' => 1,
            'price' => ['id' => 'pri_other', 'product_id' => 'pro_not_ours'],
        ]],
    ]))->assertOk();

    Http::assertNothingSent();
});

it('does not re-claim a transaction it already owns', function () {
    $this->postJson(route('cashier.webhook'), paddleTransactionPayload([
        'checkout' => ['url' => 'https://formy.co.il/redirect/checkout?_ptxn=txn_formytest0000000000000001'],
    ]))->assertOk();

    Http::assertNothingSent();
});

it('skips transactions that are already paid', function () {
    $this->postJson(route('cashier.webhook'), paddleTransactionPayload([
        'status' => 'completed',
    ]))->assertOk();

    Http::assertNothingSent();
});

it('leaves a transaction Paddle has frozen alone, including a past-due renewal', function (string $status) {
    // Sentry FORMY-PHP-58: a declined renewal is created already `past_due`,
    // and Paddle answers every PATCH on it with `transaction_immutable`.
    $this->postJson(route('cashier.webhook'), paddleTransactionPayload([
        'status' => $status,
        'origin' => 'subscription_recurring',
        'checkout' => ['url' => 'https://shared-default.example/pay?_ptxn=txn_formytest0000000000000001'],
    ], 'transaction.updated'))->assertOk();

    Http::assertNothingSent();
})->with(['billed', 'past_due', 'paid', 'canceled']);

it('never fails the webhook when Paddle rejects the patch', function () {
    Http::fake([
        'api.paddle.com/*' => Http::response(['error' => ['code' => 'forbidden']], 403),
    ]);

    $this->postJson(route('cashier.webhook'), paddleTransactionPayload())->assertOk();
});
