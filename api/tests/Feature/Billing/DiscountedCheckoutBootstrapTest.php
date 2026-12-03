<?php

use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\User;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/*
 * An approved nonprofit or student checks out with the discount already on
 * the transaction, so it counts from the first charge (from the first charge
 * after the trial, on a trial price). The server creates that transaction; the
 * browser is given its id and never the discount's.
 */

function discountedTransactionId(): string
{
    return 'txn_01discountedcheckout00000a';
}

beforeEach(function () {
    $prices = [];
    foreach (['lite', 'basic', 'pro'] as $family) {
        $prices["pricing.test.{$family}.product_id"] = "pro_test_{$family}";
        foreach (['monthly', 'yearly'] as $interval) {
            $prices["pricing.test.{$family}.pricing.{$interval}"] = "pri_test_{$family}_{$interval}";
            $prices["pricing.trial_prices.test.{$family}.{$interval}"] = "pri_test_{$family}_{$interval}_trial";
        }
    }

    config([
        'formy.pricing_enabled' => true,
        'pricing.trial_days' => 14,
        'pricing.discount_id' => 'dsc_nonprofit_student_50',
        'app.front_url' => 'https://formy.test',
        ...$prices,
    ]);

    Http::preventStrayRequests();
});

/**
 * Paddle's side: a customer for the buyer, and the transaction answer under
 * test. Faked per test because a later `Http::fake()` cannot override an
 * earlier stub for the same URL.
 */
function fakePaddleCheckout($transactionResponse = null): void
{
    Http::fake([
        '*/customers*' => Http::response(['data' => [
            'id' => 'ctm_' . Str::lower(Str::random(26)),
            'name' => 'Test',
            'email' => 'buyer@example.test',
        ]], 201),
        '*/transactions' => $transactionResponse
            ?? Http::response(['data' => ['id' => discountedTransactionId(), 'status' => 'draft']], 201),
    ]);
}

function approvedDiscountUser($test, string $type = 'nonprofit'): User
{
    $user = $test->actingAsUser();
    $test->createUserWorkspace($user);
    DiscountEligibilityRequest::create([
        'user_id' => $user->id,
        'type' => $type,
        'organization_name' => 'עמותת אור לילדים',
        'registration_number' => $type === 'nonprofit' ? '580123456' : null,
        'status' => DiscountEligibilityRequest::STATUS_APPROVED,
        'decided_at' => now(),
    ]);

    return $user;
}

function discountedBootstrap($test, string $family, string $interval)
{
    return $test->postJson(route('subscription.checkout-bootstrap', ['subscription' => $family, 'plan' => $interval]), [
        'source_surface' => 'email',
        'gate' => 'discount_approved_email',
    ]);
}

it('opens an approved user\'s checkout on a transaction that already carries the discount', function (string $family, string $interval, bool $trial) {
    fakePaddleCheckout();
    if (! $trial) {
        config(["pricing.trial_prices.test.{$family}.{$interval}" => null]);
    }
    $user = approvedDiscountUser($this);
    $expectedPrice = $trial ? "pri_test_{$family}_{$interval}_trial" : "pri_test_{$family}_{$interval}";
    $listValue = (float) config("plans.tiers.{$family}.price.{$interval}") * ($interval === 'yearly' ? 12 : 1);

    $response = discountedBootstrap($this, $family, $interval)
        ->assertOk()
        ->assertJsonPath('transaction_id', discountedTransactionId())
        ->assertJsonPath('price_id', $expectedPrice)
        ->assertJsonPath('discount.percent', 50)
        ->assertJsonPath('discount.kind', 'nonprofit')
        ->assertJsonPath('trial', $trial ? ['days' => 14] : null)
        ->assertJsonPath('custom_data.eligibility_discount', 'nonprofit')
        ->assertJsonPath('custom_data.source_surface', 'email')
        ->assertJsonPath('custom_data.gate', 'discount_approved_email');

    // What the checkout is worth is what the buyer pays.
    expect((float) $response->json('marketing_event.data.value'))->toBe(round($listValue / 2, 2));
    // The browser never learns the discount id it could reuse.
    expect($response->getContent())->not->toContain('dsc_');

    Http::assertSent(fn ($request) => $request->method() === 'POST'
        && str_ends_with($request->url(), '/transactions')
        && data_get($request->data(), 'discount_id') === 'dsc_nonprofit_student_50'
        && data_get($request->data(), 'items') === [['price_id' => $expectedPrice, 'quantity' => 1]]
        && data_get($request->data(), 'customer_id') === $user->fresh()->customer->paddle_id
        && data_get($request->data(), 'collection_mode') === 'automatic'
        && data_get($request->data(), 'custom_data.app') === 'formy'
        && data_get($request->data(), 'custom_data.user_id') === (string) $user->id
        && data_get($request->data(), 'custom_data.plan_family') === $family
        && data_get($request->data(), 'custom_data.plan') === $interval
        && data_get($request->data(), 'custom_data.eligibility_discount') === 'nonprofit'
        && data_get($request->data(), 'checkout.url') === 'https://formy.test/redirect/checkout');
})->with(['lite', 'basic', 'pro'])->with(['monthly', 'yearly'])->with([
    'on the trial price' => [true],
    'without a trial' => [false],
]);

it('sells at list price while the request is still waiting for a decision', function (string $status) {
    fakePaddleCheckout();
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);
    DiscountEligibilityRequest::create([
        'user_id' => $user->id,
        'type' => 'student',
        'organization_name' => 'הטכניון',
        'status' => $status,
    ]);

    discountedBootstrap($this, 'lite', 'monthly')
        ->assertOk()
        ->assertJsonPath('transaction_id', null)
        ->assertJsonPath('discount', null)
        ->assertJsonMissingPath('custom_data.eligibility_discount');

    Http::assertNotSent(fn ($request) => str_ends_with($request->url(), '/transactions'));
})->with(['pending', 'rejected', 'withdrawn', 'expired']);

it('sells at list price when the deployment has no discount configured', function () {
    fakePaddleCheckout();
    config(['pricing.discount_id' => null]);
    approvedDiscountUser($this);

    discountedBootstrap($this, 'basic', 'yearly')
        ->assertOk()
        ->assertJsonPath('transaction_id', null)
        ->assertJsonPath('discount', null);

    Http::assertNotSent(fn ($request) => str_ends_with($request->url(), '/transactions'));
});

it('does not quietly fall back to the full price when Paddle refuses the discounted transaction', function () {
    fakePaddleCheckout(Http::response(['error' => ['code' => 'bad_request', 'detail' => 'discount not valid']], 400));
    approvedDiscountUser($this);

    discountedBootstrap($this, 'pro', 'monthly')
        ->assertStatus(502)
        ->assertJsonPath('message', trans('messages.subscription.checkout_unavailable'));
});

it('counts the discounted checkout as a Meta purchase although Paddle reports it as API-created', function () {
    $checkout = ['app' => 'formy', 'eligibility_discount' => 'student'];

    expect(\App\Service\Marketing\MetaConversions::isCheckoutOrigin(['origin' => 'web'], []))->toBeTrue()
        ->and(\App\Service\Marketing\MetaConversions::isCheckoutOrigin(['origin' => 'api'], $checkout))->toBeTrue()
        // Any other API transaction, and every renewal, is not a purchase at checkout.
        ->and(\App\Service\Marketing\MetaConversions::isCheckoutOrigin(['origin' => 'api'], ['app' => 'formy']))->toBeFalse()
        ->and(\App\Service\Marketing\MetaConversions::isCheckoutOrigin(['origin' => 'subscription_recurring'], $checkout))->toBeFalse();
});
