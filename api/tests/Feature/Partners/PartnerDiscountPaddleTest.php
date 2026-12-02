<?php

use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Laravel\Paddle\Transaction;

/*
 * The Paddle side of partner member discounts: the discount a transaction
 * used is kept from its webhooks for the partner statement, and a read-only
 * command checks each configured discount against Paddle.
 */

const PADDLE_SIDE_MONTHLY = 'dsc_01paddlesidemonthly0000000';
const PADDLE_SIDE_YEARLY = 'dsc_01paddlesideyearly00000000';

function partnerWebhook(array $payload): Illuminate\Testing\TestResponse
{
    $body = json_encode($payload);
    $timestamp = time();
    $signature = 'ts='.$timestamp.';h1='.hash_hmac('sha256', "{$timestamp}:{$body}", 'pdl_ntfset_partnersecret');

    return test()->call('POST', '/paddle/webhook', [], [], [], [
        'HTTP_PADDLE_SIGNATURE' => $signature, 'CONTENT_TYPE' => 'application/json',
    ], $body);
}

function partnerTransactionPayload(string $eventId, string $type, string $transactionId, string $customerId, array $data = []): array
{
    return [
        'event_id' => $eventId, 'event_type' => $type, 'occurred_at' => now()->toIso8601String(),
        'data' => [
            'id' => $transactionId, 'customer_id' => $customerId, 'subscription_id' => null, 'invoice_number' => null,
            'status' => 'completed', 'currency_code' => 'ILS', 'billed_at' => now()->toIso8601String(), 'origin' => 'api',
            'details' => ['totals' => ['total' => '8260', 'tax' => '1260']],
            'custom_data' => ['app' => 'formy', 'partner_discount' => 'partner_forum_cpa'],
            'payments' => [],
            ...$data,
        ],
    ];
}

it('keeps the discount a completed transaction used, and follows later updates', function () {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_partnersecret');
    $user = $this->createUser();
    $customer = $user->customer()->create(['paddle_id' => 'ctm_'.str_repeat('p', 26)]);
    $transactionId = 'txn_'.str_repeat('q', 26);

    partnerWebhook(partnerTransactionPayload('evt_partner_completed', 'transaction.completed', $transactionId, $customer->paddle_id, [
        'discount_id' => PADDLE_SIDE_MONTHLY,
    ]))->assertOk();
    expect(Transaction::query()->where('paddle_id', $transactionId)->value('paddle_discount_id'))->toBe(PADDLE_SIDE_MONTHLY);

    // An update without the key leaves it alone.
    partnerWebhook(partnerTransactionPayload('evt_partner_updated_1', 'transaction.updated', $transactionId, $customer->paddle_id))->assertOk();
    expect(Transaction::query()->where('paddle_id', $transactionId)->value('paddle_discount_id'))->toBe(PADDLE_SIDE_MONTHLY);

    // One that says the discount came off clears it.
    partnerWebhook(partnerTransactionPayload('evt_partner_updated_2', 'transaction.updated', $transactionId, $customer->paddle_id, [
        'discount_id' => null,
    ]))->assertOk();
    expect(Transaction::query()->where('paddle_id', $transactionId)->value('paddle_discount_id'))->toBeNull();
});

it('records no discount for a transaction that used none', function () {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_partnersecret');
    $user = $this->createUser();
    $customer = $user->customer()->create(['paddle_id' => 'ctm_'.str_repeat('r', 26)]);
    $transactionId = 'txn_'.str_repeat('s', 26);

    partnerWebhook(partnerTransactionPayload('evt_plain_completed', 'transaction.completed', $transactionId, $customer->paddle_id, [
        'origin' => 'web', 'discount_id' => null,
    ]))->assertOk();

    expect(Transaction::query()->where('paddle_id', $transactionId)->sole()->paddle_discount_id)->toBeNull();
});

function paddleSideConfig(): void
{
    $config = [
        'cashier.api_key' => 'pdl_sdbx_apikey_fixture',
        'cashier.sandbox' => true,
        'pricing.partner_discounts.partner_forum_cpa.monthly.discount_id' => PADDLE_SIDE_MONTHLY,
        'pricing.partner_discounts.partner_forum_cpa.yearly.discount_id' => PADDLE_SIDE_YEARLY,
    ];
    foreach (['lite', 'basic', 'pro'] as $family) {
        $config["pricing.test.{$family}.product_id"] = "pro_test_{$family}";
        foreach (['monthly', 'yearly'] as $interval) {
            $config["pricing.test.{$family}.pricing.{$interval}"] = "pri_test_{$family}_{$interval}";
            $config["pricing.trial_prices.test.{$family}.{$interval}"] = "pri_test_{$family}_{$interval}_trial";
        }
    }
    config($config);
}

function paddleDiscount(string $id, string $amount, int $payments, array $restrictTo, array $overrides = []): array
{
    return ['data' => [
        'id' => $id, 'status' => 'active', 'type' => 'percentage', 'amount' => $amount, 'recur' => true,
        'maximum_recurring_intervals' => $payments, 'enabled_for_checkout' => true, 'expires_at' => null,
        'restrict_to' => $restrictTo, ...$overrides,
    ]];
}

function intervalPrices(string $interval): array
{
    return collect(['lite', 'basic', 'pro'])
        ->flatMap(fn ($family) => ["pri_test_{$family}_{$interval}", "pri_test_{$family}_{$interval}_trial"])
        ->all();
}

it('passes when each configured discount is what Formy promises', function () {
    paddleSideConfig();
    Http::fake([
        'sandbox-api.paddle.com/discounts/'.PADDLE_SIDE_MONTHLY => Http::response(paddleDiscount(PADDLE_SIDE_MONTHLY, '30', 4, intervalPrices('monthly'))),
        'sandbox-api.paddle.com/discounts/'.PADDLE_SIDE_YEARLY => Http::response(paddleDiscount(PADDLE_SIDE_YEARLY, '10', 1, intervalPrices('yearly'))),
    ]);

    $this->artisan('formy:partner-discounts:check')
        ->expectsOutputToContain('enabled_for_checkout is on')
        ->expectsOutput('Every configured partner discount matches its configuration.')
        ->assertExitCode(0);

    Http::assertSentCount(2);
    Http::assertSent(fn ($request) => $request->method() === 'GET');
});

it('fails on a discount that does not match, naming what to fix', function () {
    paddleSideConfig();
    // Monthly: 20% over 3 payments, and the trial copies left out.
    $monthly = collect(['lite', 'basic', 'pro'])->map(fn ($family) => "pri_test_{$family}_monthly")->all();
    Http::fake([
        'sandbox-api.paddle.com/discounts/'.PADDLE_SIDE_MONTHLY => Http::response(paddleDiscount(PADDLE_SIDE_MONTHLY, '20', 3, $monthly)),
        // Yearly: restricted to the products, which covers both intervals.
        'sandbox-api.paddle.com/discounts/'.PADDLE_SIDE_YEARLY => Http::response(paddleDiscount(PADDLE_SIDE_YEARLY, '10', 1, ['pro_test_lite', 'pro_test_basic', 'pro_test_pro'])),
    ]);

    $this->artisan('formy:partner-discounts:check')
        ->expectsOutputToContain('amount is "20", not "30"')
        ->expectsOutputToContain('maximum_recurring_intervals is 3, not 4')
        ->expectsOutputToContain('does not cover the lite monthly trial-copy price pri_test_lite_monthly_trial')
        ->assertExitCode(1);
});

it('has nothing to check when no partner discount is configured', function () {
    Http::preventStrayRequests();
    config([
        'pricing.partner_discounts.partner_forum_cpa.monthly.discount_id' => null,
        'pricing.partner_discounts.partner_forum_cpa.yearly.discount_id' => null,
    ]);

    $this->artisan('formy:partner-discounts:check')
        ->expectsOutput('No partner discount is configured; nothing to check.')
        ->assertExitCode(0);
});

it('reads the discount ids only from valid configuration', function () {
    config([
        'pricing.partner_discounts' => [
            'partner_forum_cpa' => [
                'name' => ['he' => 'פורום רואי חשבון'],
                'monthly' => ['discount_id' => ' '.PADDLE_SIDE_MONTHLY.' ', 'percent' => 30, 'payments' => 4],
                'yearly' => ['discount_id' => PADDLE_SIDE_YEARLY, 'percent' => 100, 'payments' => 1],
            ],
            'forum_cpa' => ['monthly' => ['discount_id' => 'dsc_'.str_repeat('a', 26), 'percent' => 30, 'payments' => 4]],
            'partner_empty' => ['monthly' => ['discount_id' => '', 'percent' => 30, 'payments' => 4]],
        ],
    ]);

    expect(\App\Service\Partners\PartnerDiscounts::configured())->toBe([
        'partner_forum_cpa' => [
            'name' => ['he' => 'פורום רואי חשבון', 'en' => 'פורום רואי חשבון'],
            'monthly' => ['discount_id' => PADDLE_SIDE_MONTHLY, 'percent' => 30, 'payments' => 4],
            'yearly' => null,
        ],
    ])->and(\App\Service\Partners\PartnerDiscounts::partnersByDiscountId())->toBe([PADDLE_SIDE_MONTHLY => 'partner_forum_cpa']);
});
