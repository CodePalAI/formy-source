<?php

use App\Http\Resources\UserResource;
use App\Models\Billing\Subscription;
use App\Service\Billing\PaddleTrialOffer;
use App\Service\Billing\SubscriptionPriceBook;
use App\Service\BillingHelper;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/*
 * The first-time-buyer trial at checkout. Paddle runs it: the checkout sells
 * the trial copy of the plan price, and nothing here grants anything. What is
 * tested is which price the checkout opens with, and that a subscription
 * started on a trial price is still recognised as the plan it is.
 */

beforeEach(function () {
    config([
        'formy.pricing_enabled' => true,
        'pricing.trial_days' => 14,
        'pricing.test.lite.product_id' => 'pro_test_lite',
        'pricing.test.lite.pricing.monthly' => 'pri_test_lite_monthly',
        'pricing.test.lite.pricing.yearly' => 'pri_test_lite_yearly',
        'pricing.trial_prices.test.lite.monthly' => 'pri_test_lite_monthly_trial',
        'pricing.trial_prices.test.lite.yearly' => null,
    ]);
    Http::fake([
        '*/customers*' => Http::response(['data' => [
            'id' => 'ctm_' . Str::lower(Str::random(26)),
            'name' => 'Test',
            'email' => 'buyer@example.test',
        ]], 201),
    ]);
});

function trialCheckout($test, string $plan = 'monthly')
{
    return $test->postJson(route('subscription.checkout-bootstrap', ['subscription' => 'lite', 'plan' => $plan]));
}

it('opens a first-time buyer\'s checkout on the trial price', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    trialCheckout($this)->assertOk()
        ->assertJsonPath('price_id', 'pri_test_lite_monthly_trial')
        ->assertJsonPath('trial.days', 14)
        ->assertJsonPath('custom_data.trial_days', '14')
        ->assertJsonPath('custom_data.plan_family', 'lite');
});

it('sells a cycle with no trial price exactly as before', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    trialCheckout($this, 'yearly')->assertOk()
        ->assertJsonPath('price_id', 'pri_test_lite_yearly')
        ->assertJsonPath('trial', null)
        ->assertJsonMissingPath('custom_data.trial_days');
});

it('never offers a second trial to an account that has held a subscription', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);
    $user->subscriptions()->create([
        'type' => 'default', 'paddle_id' => 'sub_' . Str::lower(Str::random(26)), 'status' => 'canceled',
    ]);
    $user->flushCache();

    trialCheckout($this)->assertOk()
        ->assertJsonPath('price_id', 'pri_test_lite_monthly')
        ->assertJsonPath('trial', null);

    expect(app(PaddleTrialOffer::class)->eligible($user->fresh()))->toBeFalse();
});

it('is off everywhere until a trial price is configured', function () {
    config(['pricing.trial_prices.test.lite.monthly' => '']);
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    trialCheckout($this)->assertOk()->assertJsonPath('price_id', 'pri_test_lite_monthly');

    expect(PaddleTrialOffer::publicOffer())->toBeNull()
        ->and(PlanPolicy::publicMatrix()['trial'])->toBeNull()
        ->and((new UserResource($user))->toArray(request())['checkout_trial_eligible'])->toBeFalse();
});

it('tells the client which plans carry the trial, and whether this account still qualifies', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    expect(PlanPolicy::publicMatrix()['trial'])->toBe([
        'days' => 14,
        'plans' => [
            'lite' => ['monthly' => true, 'yearly' => false],
            'basic' => ['monthly' => false, 'yearly' => false],
            'pro' => ['monthly' => false, 'yearly' => false],
        ],
    ]);
    $this->getJson(route('user.current'))->assertOk()->assertJsonPath('checkout_trial_eligible', true);
});

it('recognises a subscription started on a trial price as the plan it renews into', function () {
    config(['plans.tiers.lite.price.monthly' => 35]);
    $user = $this->createUser();
    $subscription = $user->subscriptions()->create([
        'type' => 'default', 'paddle_id' => 'sub_' . Str::lower(Str::random(26)), 'status' => 'trialing',
        'trial_ends_at' => now()->addDays(14),
    ]);
    $subscription->items()->create([
        'product_id' => 'pro_test_lite', 'price_id' => 'pri_test_lite_monthly_trial', 'status' => 'trialing', 'quantity' => 1,
    ]);

    $price = SubscriptionPriceBook::forSubscription(Subscription::with('items')->find($subscription->id));

    expect($price)->toMatchArray(['tier' => 'lite', 'interval' => 'month', 'amount' => 3500])
        ->and(BillingHelper::getLineItemInterval($subscription->items()->first()))->toBe('monthly')
        ->and(BillingHelper::prorationBillingMode($subscription))->toBe('do_not_bill');

    $subscription->forceFill(['status' => 'active'])->save();
    expect(BillingHelper::prorationBillingMode($subscription))->toBe('prorated_immediately');
});

it('keeps the trial prices out of the fingerprinted entitlement config', function () {
    // The native entitlement manifest hashes `pricing.{env}`. A trial id in
    // there would change the sealed fingerprint on deploy, and again each
    // time an id was set, breaking every entitlement scope until re-sealed.
    foreach (['production', 'test'] as $environment) {
        foreach (['lite', 'basic', 'pro'] as $family) {
            expect(config("pricing.{$environment}.{$family}"))->not->toHaveKey('trial_pricing');
        }
    }

    $manifest = app(\App\Service\Plans\NativeEntitlementManifest::class);
    $before = $manifest->fingerprint();
    config([
        'pricing.trial_prices.test.basic.yearly' => 'pri_test_basic_yearly_trial',
        'pricing.trial_prices.production.pro.monthly' => 'pri_live_pro_monthly_trial',
        'pricing.trial_offer_enabled' => false,
        'pricing.trial_days' => 7,
    ]);

    expect($manifest->fingerprint())->toBe($before);
});

it('stops offering the trial without forgetting the subscriptions that started on it', function () {
    config(['pricing.trial_offer_enabled' => false, 'plans.tiers.lite.price.monthly' => 35]);
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    trialCheckout($this)->assertOk()
        ->assertJsonPath('price_id', 'pri_test_lite_monthly')
        ->assertJsonPath('trial', null);
    expect(PaddleTrialOffer::publicOffer())->toBeNull()
        ->and(SubscriptionPriceBook::index())->toHaveKey('pri_test_lite_monthly_trial');
});

it('bills a change normally once the trial has ended by our own clock', function () {
    $user = $this->createUser();
    $subscription = $user->subscriptions()->create([
        'type' => 'default', 'paddle_id' => 'sub_' . Str::lower(Str::random(26)), 'status' => 'trialing',
        'trial_ends_at' => now()->subMinute(),
    ]);

    // Paddle may already have charged month one; the webhook saying so is late.
    expect(BillingHelper::prorationBillingMode($subscription))->toBe('prorated_immediately');
});

it('resumes an abandoned trial checkout as a trial, and only while the account still qualifies', function () {
    $user = $this->createUser();
    $user->customer()->create(['paddle_id' => 'ctm_trial_owner', 'name' => 'x', 'email' => $user->email]);
    $transactionId = 'txn_' . str_repeat('t', 26);
    $context = new \App\Service\PaddleCheckoutContext(fn () => [
        'id' => $transactionId,
        'customer_id' => 'ctm_trial_owner',
        'origin' => 'web',
        'status' => 'ready',
        'collection_mode' => 'automatic',
        'custom_data' => ['app' => 'formy', 'user_id' => (string) $user->id, 'plan_family' => 'lite', 'plan' => 'monthly', 'trial_days' => '14'],
        'items' => [['price' => ['id' => 'pri_test_lite_monthly_trial']]],
    ]);

    expect($context->resolve($user->fresh(), $transactionId))->toMatchArray([
        'flow' => 'new_subscription_recovery',
        'plan_family' => 'lite',
        'plan' => 'monthly',
        'trial' => ['days' => 14],
    ]);

    $user->subscriptions()->create(['type' => 'default', 'paddle_id' => 'sub_' . Str::lower(Str::random(26)), 'status' => 'canceled']);
    expect($context->resolve($user->fresh(), $transactionId))->toBeNull();
});

it('does not start a workspace\'s trial over for each new admin', function () {
    $first = $this->createUser();
    $workspace = $this->createUserWorkspace($first);
    $first->subscriptions()->create([
        'type' => 'default', 'paddle_id' => 'sub_' . Str::lower(Str::random(26)), 'status' => 'canceled',
    ]);
    $second = $this->createUser();
    $workspace->users()->attach($second->id, ['role' => 'admin']);
    $member = $this->createUser();
    $this->createUserWorkspace($member);

    $offer = app(PaddleTrialOffer::class);
    expect($offer->eligible($second->fresh()))->toBeFalse()
        ->and($offer->eligible($member->fresh()))->toBeTrue();
});
