<?php

use App\Console\Commands\VerifyPaddlePrices;
use Illuminate\Support\Facades\Http;

/**
 * The command exists to catch catalogue wiring mistakes, so each test below
 * plants exactly one realistic mistake and proves it is reported.
 */
beforeEach(function () {
    config()->set('app.env', 'testing');
    config()->set('formy.pricing_enabled', true);
    config()->set('plans.currency', 'ILS');

    // Only the seat add-on plus one plan family, to keep the fake catalogue small.
    config()->set('plans.tiers.lite.price', ['monthly' => 35, 'yearly' => 29]);
    config()->set('plans.tiers.basic.price', ['monthly' => 89, 'yearly' => 74]);
    config()->set('plans.tiers.pro.price', ['monthly' => 179, 'yearly' => 149]);
    config()->set('plans.extra_seat_price', ['monthly' => 29, 'yearly' => 25]);

    foreach (['lite' => 'pro_lite', 'basic' => 'pro_basic', 'pro' => 'pro_pro', 'extra_user' => 'pro_seat'] as $family => $product) {
        config()->set("pricing.test.$family.product_id", $product);
        config()->set("pricing.test.$family.pricing", [
            'monthly' => "pri_{$family}_m",
            'yearly' => "pri_{$family}_y",
        ]);
    }
});

/**
 * Paddle's price payload, correct by default so each test can bend one field.
 *
 * @param array<string, mixed> $overrides
 */
function paddlePrice(string $id, int $majorAmount, string $interval, string $productId, array $overrides = []): array
{
    return array_merge([
        'id' => $id,
        'product_id' => $productId,
        'status' => 'active',
        'unit_price' => ['amount' => (string) ($majorAmount * 100), 'currency_code' => 'ILS'],
        'billing_cycle' => ['interval' => $interval, 'frequency' => 1],
    ], $overrides);
}

/**
 * Serves a correct catalogue, with per-price overrides applied on top.
 *
 * @param array<string, array<string, mixed>> $mutations
 */
function fakePaddleCatalogue(array $mutations = []): void
{
    $correct = [
        'pri_lite_m' => paddlePrice('pri_lite_m', 35, 'month', 'pro_lite'),
        'pri_lite_y' => paddlePrice('pri_lite_y', 348, 'year', 'pro_lite'),
        'pri_basic_m' => paddlePrice('pri_basic_m', 89, 'month', 'pro_basic'),
        'pri_basic_y' => paddlePrice('pri_basic_y', 888, 'year', 'pro_basic'),
        'pri_pro_m' => paddlePrice('pri_pro_m', 179, 'month', 'pro_pro'),
        'pri_pro_y' => paddlePrice('pri_pro_y', 1788, 'year', 'pro_pro'),
        'pri_extra_user_m' => paddlePrice('pri_extra_user_m', 29, 'month', 'pro_seat'),
        'pri_extra_user_y' => paddlePrice('pri_extra_user_y', 300, 'year', 'pro_seat'),
    ];

    foreach ($mutations as $id => $override) {
        $correct[$id] = array_merge($correct[$id], $override);
    }

    Http::fake(function ($request) use ($correct) {
        foreach ($correct as $id => $price) {
            if (str_contains($request->url(), 'prices/' . $id)) {
                return Http::response(['data' => $price]);
            }
        }

        return Http::response(['data' => null], 404);
    });
}

it('passes when every price matches the advertised ladder', function () {
    fakePaddleCatalogue();

    $this->artisan('plans:verify-paddle-prices')
        ->expectsOutputToContain('Every configured Paddle price matches the advertised ladder.')
        ->assertSuccessful();
});

it('catches a yearly price charging the monthly figure', function () {
    // The wiring trap: ₪29 entered as the yearly price instead of ₪29 x 12.
    fakePaddleCatalogue([
        'pri_lite_y' => ['unit_price' => ['amount' => '2900', 'currency_code' => 'ILS']],
    ]);

    $this->artisan('plans:verify-paddle-prices')
        ->expectsOutputToContain('exactly one twelfth')
        ->assertFailed();
});

it('catches the yearly price pasted into the monthly slot', function () {
    fakePaddleCatalogue([
        'pri_basic_m' => ['unit_price' => ['amount' => '106800', 'currency_code' => 'ILS']],
    ]);

    $this->artisan('plans:verify-paddle-prices')
        ->expectsOutputToContain('exactly twelve times')
        ->assertFailed();
});

it('catches a price that renews on the wrong interval', function () {
    fakePaddleCatalogue([
        'pri_pro_y' => ['billing_cycle' => ['interval' => 'month', 'frequency' => 1]],
    ]);

    $this->artisan('plans:verify-paddle-prices')
        ->expectsOutputToContain('renews every 1 month(s)')
        ->assertFailed();
});

it('catches a price created under the wrong product', function () {
    // Access is mapped from the product id, so this would hand a Lite payer
    // whatever tier the Pro product maps to.
    fakePaddleCatalogue([
        'pri_lite_m' => ['product_id' => 'pro_pro'],
    ]);

    $this->artisan('plans:verify-paddle-prices')
        ->expectsOutputToContain('granted the wrong tier')
        ->assertFailed();
});

it('catches a price in the wrong currency', function () {
    fakePaddleCatalogue([
        'pri_basic_y' => ['unit_price' => ['amount' => '88800', 'currency_code' => 'USD']],
    ]);

    $this->artisan('plans:verify-paddle-prices')
        ->expectsOutputToContain('priced in USD')
        ->assertFailed();
});

it('catches an archived price', function () {
    fakePaddleCatalogue([
        'pri_pro_m' => ['status' => 'archived'],
    ]);

    $this->artisan('plans:verify-paddle-prices')
        ->expectsOutputToContain('checkout will refuse it')
        ->assertFailed();
});

it('reports a seat price that was never configured', function () {
    config()->set('pricing.test.extra_user.pricing', ['monthly' => '', 'yearly' => '']);
    fakePaddleCatalogue();

    $this->artisan('plans:verify-paddle-prices')
        ->expectsOutputToContain('seats cannot be billed')
        ->assertFailed();
});

it('reports a price id Paddle does not know', function () {
    config()->set('pricing.test.pro.pricing.monthly', 'pri_from_sandbox');
    fakePaddleCatalogue();

    $this->artisan('plans:verify-paddle-prices')
        ->expectsOutputToContain('other environment')
        ->assertFailed();
});

it('stays quiet when the instance does not sell anything', function () {
    config()->set('formy.pricing_enabled', false);

    $this->artisan('plans:verify-paddle-prices')
        ->expectsOutputToContain('Pricing is disabled')
        ->assertSuccessful();
});

it('expects the seat prices the plan matrix advertises', function () {
    // Pins the arithmetic itself: if someone edits the ladder, the expected
    // Paddle amounts must move with it rather than staying at 29/300.
    $command = new VerifyPaddlePrices();
    $method = new ReflectionMethod($command, 'expectations');
    $method->setAccessible(true);

    $seats = collect($method->invoke($command))->where('family', 'extra_user')->keyBy('interval');

    expect($seats['monthly']['amount'])->toBe(29.0)
        ->and($seats['yearly']['amount'])->toBe(300.0);
});

it('names the credentials when Paddle rejects every read', function () {
    // The real 2026-08 incident: the key in .env had expired, and Paddle
    // answered all eight reads with the same generic "forbidden". Reporting it
    // per price produced eight identical lines that named no cause, and sent
    // the reader auditing price permissions that were already correct.
    Http::fake(fn () => Http::response([
        'error' => [
            'type' => 'request_error',
            'code' => 'forbidden',
            'detail' => "You aren't permitted to perform this request.",
        ],
    ], 403));

    $this->artisan('plans:verify-paddle-prices')
        ->expectsOutputToContain('credentials problem rather than a pricing one')
        ->assertFailed();
});

it('does not blame credentials when only one price is unreadable', function () {
    // A single forbidden read is a price-level fact, not an account-level one,
    // so the per-price detail has to survive.
    $calls = 0;
    Http::fake(function ($request) use (&$calls) {
        $calls++;
        if (str_contains($request->url(), 'prices/pri_lite_m')) {
            return Http::response(['error' => ['code' => 'forbidden', 'detail' => "You aren't permitted to perform this request."]], 403);
        }

        return Http::response(['data' => match (true) {
            str_contains($request->url(), 'pri_lite_y') => paddlePrice('pri_lite_y', 348, 'year', 'pro_lite'),
            str_contains($request->url(), 'pri_basic_m') => paddlePrice('pri_basic_m', 89, 'month', 'pro_basic'),
            str_contains($request->url(), 'pri_basic_y') => paddlePrice('pri_basic_y', 888, 'year', 'pro_basic'),
            str_contains($request->url(), 'pri_pro_m') => paddlePrice('pri_pro_m', 179, 'month', 'pro_pro'),
            str_contains($request->url(), 'pri_pro_y') => paddlePrice('pri_pro_y', 1788, 'year', 'pro_pro'),
            str_contains($request->url(), 'pri_extra_user_m') => paddlePrice('pri_extra_user_m', 29, 'month', 'pro_seat'),
            default => paddlePrice('pri_extra_user_y', 300, 'year', 'pro_seat'),
        }]);
    });

    $this->artisan('plans:verify-paddle-prices')
        ->doesntExpectOutputToContain('credentials problem rather than a pricing one')
        ->assertFailed();
});

/**
 * The first-time-buyer trial sells a copy of each plan price. The copy renews
 * at the plan's amount, so it is held to the same row, plus the trial the app
 * promises in its copy.
 */
function fakeTrialCatalogue(array $trial): void
{
    config()->set('pricing.trial_days', 14);
    config()->set('pricing.trial_prices.test.lite', ['monthly' => 'pri_lite_m_trial', 'yearly' => null]);
    $catalogue = [
        'pri_lite_m_trial' => paddlePrice('pri_lite_m_trial', 35, 'month', 'pro_lite', ['trial_period' => $trial]),
    ];
    foreach ([['lite', 35, 348], ['basic', 89, 888], ['pro', 179, 1788], ['extra_user', 29, 300]] as [$family, $monthly, $yearly]) {
        $product = ['lite' => 'pro_lite', 'basic' => 'pro_basic', 'pro' => 'pro_pro', 'extra_user' => 'pro_seat'][$family];
        $catalogue["pri_{$family}_m"] = paddlePrice("pri_{$family}_m", $monthly, 'month', $product);
        $catalogue["pri_{$family}_y"] = paddlePrice("pri_{$family}_y", $yearly, 'year', $product);
    }

    Http::fake(function ($request) use ($catalogue) {
        foreach ($catalogue as $id => $price) {
            if (preg_match('#prices/' . preg_quote($id, '#') . '$#', $request->url())) {
                return Http::response(['data' => $price]);
            }
        }

        return Http::response(['data' => null], 404);
    });
}

it('checks a configured trial price against the plan and the promised trial', function () {
    fakeTrialCatalogue(['interval' => 'day', 'frequency' => 14, 'requires_payment_method' => true, 'unit_price' => null]);

    $this->artisan('plans:verify-paddle-prices')
        ->expectsOutputToContain('lite / monthly (trial)')
        ->expectsOutputToContain('Every configured Paddle price matches the advertised ladder.')
        ->assertSuccessful();
});

it('catches a trial price whose trial is not the one the app promises', function () {
    fakeTrialCatalogue(['interval' => 'day', 'frequency' => 7, 'requires_payment_method' => true, 'unit_price' => null]);

    $this->artisan('plans:verify-paddle-prices')
        ->expectsOutputToContain('the app promises 14 days')
        ->assertFailed();
});
