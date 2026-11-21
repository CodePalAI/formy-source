<?php

use App\Service\BillingHelper;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\Log;

/**
 * Every plan we advertise must be purchasable. A tier is rendered from
 * config/plans.php but charged via a Paddle price id from config/pricing.php,
 * and when those drift a customer can pick a plan they can never pay for.
 */
function configureTestCatalog(array $overrides = []): void
{
    $catalog = [];
    foreach (['lite', 'basic', 'pro', 'extra_user'] as $family) {
        $catalog["pricing.test.$family.pricing.monthly"] = "pri_{$family}_monthly";
        $catalog["pricing.test.$family.pricing.yearly"] = "pri_{$family}_yearly";
    }

    config(array_merge($catalog, $overrides));
}

it('treats a family as purchasable only when both intervals are configured', function () {
    configureTestCatalog(['pricing.test.lite.pricing.yearly' => null]);

    expect(BillingHelper::isPurchasable('basic'))->toBeTrue()
        ->and(BillingHelper::isPurchasable('lite'))->toBeFalse()
        ->and(BillingHelper::isPurchasable('lite', 'monthly'))->toBeTrue()
        ->and(BillingHelper::isPurchasable('lite', 'yearly'))->toBeFalse();
});

it('treats a blank price id as missing', function () {
    // Unset env vars read back as '' rather than null.
    configureTestCatalog(['pricing.test.pro.pricing.monthly' => '']);

    expect(BillingHelper::priceId('pro', 'monthly'))->toBeNull()
        ->and(BillingHelper::isPurchasable('pro'))->toBeFalse();
});

it('reports which advertised families cannot be sold', function () {
    configureTestCatalog([
        'pricing.test.lite.pricing.monthly' => null,
        'pricing.test.lite.pricing.yearly' => null,
        'pricing.test.basic.pricing.yearly' => null,
    ]);

    expect(BillingHelper::unpurchasableFamilies())->toBe([
        'lite' => ['monthly', 'yearly'],
        'basic' => ['yearly'],
    ]);
});

it('reports a missing seat price, which bills nothing rather than failing loudly', function () {
    // The state a fresh Paddle catalog is in: the tier products have prices but
    // "Formy Extra User" has none. Checkout still works, so nothing looks
    // broken, while every seat over the bundle is handed out free.
    configureTestCatalog([
        'pricing.test.extra_user.pricing.monthly' => null,
        'pricing.test.extra_user.pricing.yearly' => null,
    ]);

    expect(BillingHelper::unpurchasableFamilies())->toBe([
        'extra_user' => ['monthly', 'yearly'],
    ]);
});

it('reports a seat price configured for only one cadence', function () {
    // Easy to do by hand: create the monthly seat, forget the yearly one. Every
    // annual customer over their bundle is then free.
    configureTestCatalog(['pricing.test.extra_user.pricing.yearly' => null]);

    expect(BillingHelper::unpurchasableFamilies())->toBe([
        'extra_user' => ['yearly'],
    ]);
});

it('keeps the seat add-on out of tier gating and the public matrix', function () {
    // extra_user has to be absent here: it is not a tier anyone subscribes to,
    // and leaking it into the matrix would render a fourth column.
    configureTestCatalog();

    expect(BillingHelper::selfServeFamilies())->toBe(['lite', 'basic', 'pro'])
        ->and(PlanPolicy::publicMatrix()['purchasable'])
        ->toBe(['lite' => true, 'basic' => true, 'pro' => true]);
});

it('publishes purchasability to the client so the UI never offers a dead plan', function () {
    configureTestCatalog(['pricing.test.lite.pricing.monthly' => null]);

    expect(PlanPolicy::publicMatrix()['purchasable'])
        ->toBe(['lite' => false, 'basic' => true, 'pro' => true]);
});

it('advertises every self-serve tier as purchasable when the catalog is complete', function () {
    configureTestCatalog();

    // Guards the rule directly: nothing on the pricing ladder may be unsellable.
    foreach (PlanPolicy::publicMatrix()['purchasable'] as $family => $purchasable) {
        expect($purchasable)->toBeTrue("plan [$family] is advertised but not purchasable");
    }
});

it('fails the verification command and alerts when a plan cannot be sold', function () {
    config(['paddle.api_key' => 'test_key', 'formy.pricing_enabled' => true]);
    configureTestCatalog(['pricing.test.pro.pricing.yearly' => null]);

    Log::shouldReceive('error')
        ->once()
        ->withArgs(fn ($message, $context) => $message === 'Advertised plans are not purchasable'
            && $context['missing'] === ['pro' => ['yearly']]);

    $this->artisan('plans:verify-purchasable')->assertExitCode(1);
});

it('passes verification when every advertised plan is purchasable', function () {
    config(['paddle.api_key' => 'test_key', 'formy.pricing_enabled' => true]);
    configureTestCatalog();

    $this->artisan('plans:verify-purchasable')->assertExitCode(0);
});
