<?php

use App\Models\User;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| Paddle cancellation webhook lifecycle
|--------------------------------------------------------------------------
|
| Cancelling happens inside Paddle's hosted portal, so the app only learns
| about it through webhooks. This pins the two-step lifecycle that decides
| whether a customer keeps paid features:
|
|   subscription.updated  (scheduled_change.action = cancel) → grace period
|   subscription.canceled (status = canceled)                → entitlement off
|
| A regression here either bills-but-locks-out a paying customer, or leaves
| a churned customer on a paid plan for free.
|
*/

function subscribedUserForWebhook(): array
{
    $user = User::factory()->create();
    $user->customer()->create([
        'paddle_id' => 'ctm_' . Str::random(10),
        'name' => $user->name,
        'email' => $user->email,
    ]);

    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test',
        'price_id' => 'pri_test',
        'status' => 'active',
        'quantity' => 1,
    ]);

    $user->flushCache();

    return [$user, $subscription];
}

function paddleSubscriptionPayload($subscription, array $data = []): array
{
    return [
        'event_type' => $data['event_type'] ?? 'subscription.updated',
        'data' => array_merge([
            'id' => $subscription->paddle_id,
            'status' => 'active',
            'customer_id' => $subscription->billable->customer->paddle_id,
            'custom_data' => ['subscription_type' => 'default'],
            'items' => [[
                'status' => 'active',
                'quantity' => 1,
                'price' => ['id' => 'pri_test', 'product_id' => 'prod_test'],
            ]],
        ], $data['data'] ?? []),
    ];
}

it('keeps the customer entitled during the cancellation grace period', function () {
    [$user, $subscription] = subscribedUserForWebhook();
    $effectiveAt = now()->addDays(9);

    $this->postJson(route('cashier.webhook'), paddleSubscriptionPayload($subscription, [
        'data' => [
            'status' => 'active',
            'scheduled_change' => [
                'action' => 'cancel',
                'effective_at' => $effectiveAt->toIso8601String(),
            ],
        ],
    ]))->assertOk();

    $subscription->refresh();

    expect($subscription->status)->toBe('active');
    expect($subscription->ends_at)->not->toBeNull();
    expect($subscription->onGracePeriod())->toBeTrue();

    // Still paying through the period, so paid features must stay on.
    expect($user->fresh()->hasActiveDefaultSubscription())->toBeTrue();
    expect($user->fresh()->is_subscribed)->toBeTrue();
});

it('revokes entitlement once Paddle confirms the cancellation', function () {
    [$user, $subscription] = subscribedUserForWebhook();

    // Warm the cached entitlement so we also prove the cache is invalidated.
    expect($user->is_subscribed)->toBeTrue();

    $this->postJson(route('cashier.webhook'), paddleSubscriptionPayload($subscription, [
        'event_type' => 'subscription.canceled',
        'data' => [
            'status' => 'canceled',
            'canceled_at' => now()->subMinute()->toIso8601String(),
        ],
    ]))->assertOk();

    $subscription->refresh();

    expect($subscription->status)->toBe('canceled');
    expect($subscription->onGracePeriod())->toBeFalse();

    $fresh = User::find($user->id);
    expect($fresh->hasActiveDefaultSubscription())->toBeFalse();
    expect($fresh->is_subscribed)->toBeFalse();
});

it('restores entitlement when a scheduled cancellation is reverted', function () {
    [$user, $subscription] = subscribedUserForWebhook();

    $this->postJson(route('cashier.webhook'), paddleSubscriptionPayload($subscription, [
        'data' => [
            'scheduled_change' => [
                'action' => 'cancel',
                'effective_at' => now()->addDays(9)->toIso8601String(),
            ],
        ],
    ]))->assertOk();

    expect($subscription->fresh()->onGracePeriod())->toBeTrue();

    // Customer hit "keep my subscription" in the Paddle portal.
    $this->postJson(route('cashier.webhook'), paddleSubscriptionPayload($subscription))->assertOk();

    $subscription->refresh();
    expect($subscription->ends_at)->toBeNull();
    expect($subscription->onGracePeriod())->toBeFalse();
    expect($subscription->status)->toBe('active');
    expect(User::find($user->id)->is_subscribed)->toBeTrue();
});

it('ignores a cancellation webhook for an unknown subscription', function () {
    $this->postJson(route('cashier.webhook'), [
        'event_type' => 'subscription.canceled',
        'data' => [
            'id' => 'sub_does_not_exist',
            'status' => 'canceled',
            'canceled_at' => now()->toIso8601String(),
        ],
    ])->assertOk();
});
