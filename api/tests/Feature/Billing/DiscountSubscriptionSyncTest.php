<?php

use App\Models\AdminAlert;
use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\Billing\Subscription;
use App\Models\User;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

/*
 * Paddle reports the discount a subscription carries on every subscription
 * webhook. It is kept on the local row, quoted back to the customer on their
 * billing screen, and compared with the eligibility on file: a mismatch goes
 * to the moderation queue, never to an automatic Paddle write.
 */

beforeEach(function () {
    Http::preventStrayRequests();
    Mail::fake();
    Config::set('pricing.discount_id', 'dsc_nonprofit_student_50');
    config([
        'pricing.test.lite.product_id' => 'prod_test_lite',
        'pricing.test.lite.pricing.monthly' => 'pri_test_lite_monthly',
    ]);
});

function discountWebhookCustomer(bool $approved): User
{
    $user = User::factory()->create();
    $user->customer()->create([
        'paddle_id' => 'ctm_' . Str::lower(Str::random(26)),
        'name' => $user->name,
        'email' => $user->email,
    ]);

    if ($approved) {
        DiscountEligibilityRequest::create([
            'user_id' => $user->id,
            'type' => 'nonprofit',
            'organization_name' => 'עמותת אור לילדים',
            'registration_number' => '580123456',
            'status' => DiscountEligibilityRequest::STATUS_APPROVED,
            'decided_at' => now(),
        ]);
    }

    return $user;
}

function discountedSubscriptionPayload(User $user, string $event, ?array $discount, array $data = []): array
{
    return [
        'event_type' => $event,
        'occurred_at' => now()->toIso8601String(),
        'data' => array_merge([
            'id' => 'sub_discountsync' . $user->id,
            'status' => 'active',
            'customer_id' => $user->customer->paddle_id,
            'custom_data' => ['subscription_type' => 'default', 'app' => 'formy'],
            'items' => [[
                'status' => 'active',
                'quantity' => 1,
                'price' => ['id' => 'pri_test_lite_monthly', 'product_id' => 'prod_test_lite'],
            ]],
            'discount' => $discount,
        ], $data),
    ];
}

function recurringNonprofitDiscount(): array
{
    return [
        'id' => 'dsc_nonprofit_student_50',
        'starts_at' => now()->toIso8601String(),
        'ends_at' => null,
        'type' => 'recurring',
    ];
}

it('keeps the discount Paddle reports on the subscription, and quotes the customer the discounted price', function () {
    $user = discountWebhookCustomer(approved: true);

    $this->postJson(route('cashier.webhook'), discountedSubscriptionPayload($user, 'subscription.created', recurringNonprofitDiscount()))
        ->assertOk();

    $subscription = Subscription::firstWhere('paddle_id', 'sub_discountsync' . $user->id);
    expect($subscription->paddle_discount_id)->toBe('dsc_nonprofit_student_50')
        ->and($subscription->discount_type)->toBe('recurring')
        ->and($subscription->discount_ends_at)->toBeNull();
    expect(AdminAlert::count())->toBe(0);

    $user->flushCache();
    $this->actingAsUser($user);
    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.price.amount', 3500)
        ->assertJsonPath('subscription.price.discount.percent', 50)
        ->assertJsonPath('subscription.price.discount.amount', 1750)
        ->assertJsonPath('subscription.price.discount.monthly_amount', 1750);
});

it('flags a new subscription that carries the discount without an approval', function () {
    $user = discountWebhookCustomer(approved: false);

    $this->postJson(route('cashier.webhook'), discountedSubscriptionPayload($user, 'subscription.created', recurringNonprofitDiscount()))
        ->assertOk();

    $alert = AdminAlert::sole();
    expect($alert->type)->toBe(AdminAlert::TYPE_DISCOUNT_UNVERIFIED)
        ->and($alert->user_id)->toBe($user->id)
        ->and($alert->severity)->toBe(AdminAlert::SEVERITY_WARNING);
});

it('flags an approved user whose subscription started without the discount', function () {
    $user = discountWebhookCustomer(approved: true);

    $this->postJson(route('cashier.webhook'), discountedSubscriptionPayload($user, 'subscription.created', null))
        ->assertOk();

    expect(AdminAlert::sole()->type)->toBe(AdminAlert::TYPE_DISCOUNT_MISSING);

    // Nor is the missing discount quoted to them as if they had it.
    $user->flushCache();
    $this->actingAsUser($user);
    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.price.amount', 3500)
        ->assertJsonMissingPath('subscription.price.discount');
});

it('flags a trial that Paddle started with a one-off discount instead of the recurring one', function () {
    $user = discountWebhookCustomer(approved: true);

    $this->postJson(route('cashier.webhook'), discountedSubscriptionPayload($user, 'subscription.created', [
        ...recurringNonprofitDiscount(),
        'type' => 'one-off',
        'ends_at' => now()->addDays(44)->toIso8601String(),
    ], [
        'status' => 'trialing',
        'next_billed_at' => now()->addDays(14)->toIso8601String(),
    ]))->assertOk();

    $subscription = Subscription::firstWhere('paddle_id', 'sub_discountsync' . $user->id);
    expect($subscription->discount_type)->toBe('one-off')
        ->and($subscription->discount_ends_at)->not->toBeNull();
    expect(AdminAlert::sole()->type)->toBe(AdminAlert::TYPE_DISCOUNT_MISSING);
});

it('flags an approved subscription that loses the discount', function () {
    $user = discountWebhookCustomer(approved: true);
    $this->postJson(route('cashier.webhook'), discountedSubscriptionPayload($user, 'subscription.created', recurringNonprofitDiscount()))
        ->assertOk();
    expect(AdminAlert::count())->toBe(0);

    $this->travel(1)->minutes();
    $this->postJson(route('cashier.webhook'), discountedSubscriptionPayload($user, 'subscription.updated', null))
        ->assertOk();

    expect(Subscription::firstWhere('paddle_id', 'sub_discountsync' . $user->id)->paddle_discount_id)->toBeNull();
    expect(AdminAlert::sole()->type)->toBe(AdminAlert::TYPE_DISCOUNT_MISSING);
});

it('leaves a discount a moderator applied by hand alone', function () {
    $user = discountWebhookCustomer(approved: false);
    $this->postJson(route('cashier.webhook'), discountedSubscriptionPayload($user, 'subscription.created', null))
        ->assertOk();

    $this->travel(1)->minutes();
    $this->postJson(route('cashier.webhook'), discountedSubscriptionPayload($user, 'subscription.updated', recurringNonprofitDiscount()))
        ->assertOk();

    expect(Subscription::firstWhere('paddle_id', 'sub_discountsync' . $user->id)->paddle_discount_id)->toBe('dsc_nonprofit_student_50');
    expect(AdminAlert::count())->toBe(0);
});
