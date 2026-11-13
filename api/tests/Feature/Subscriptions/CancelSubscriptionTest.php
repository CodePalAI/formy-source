<?php

use App\Service\Admin\AdminSubscriptionService;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| Customer-driven cancel / resume
|--------------------------------------------------------------------------
|
| Covers SubscriptionController::cancelSubscription and ::resumeSubscription
| — the pair behind the "ניהול מנוי" settings tab. Cancellation is always
| scheduled for the end of the paid period, and only ever offered on a real
| Paddle subscription: admin grants and lifetime licenses have no Paddle
| object to act on, so the endpoints must refuse them rather than blow up
| mid-request.
|
*/

beforeEach(function () {
    Http::preventStrayRequests();
});

/**
 * An active Paddle-billed `default` subscription for the given family, priced
 * from the test catalog so the overview payload can resolve a real plan.
 */
function subscribeCustomer($user, string $family = 'pro', string $interval = 'monthly')
{
    config([
        "pricing.test.$family.product_id" => "prod_test_$family",
        "pricing.test.$family.pricing.$interval" => "pri_test_{$family}_{$interval}",
    ]);

    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => "prod_test_$family",
        'price_id' => "pri_test_{$family}_{$interval}",
        'status' => 'active',
        'quantity' => 1,
    ]);

    $user->flush();

    return $subscription;
}

it('schedules the cancellation for the end of the paid period', function () {
    $user = $this->createUser();
    $subscription = subscribeCustomer($user);
    $this->actingAsUser($user);

    $effectiveAt = now()->addMonth()->startOfSecond();
    Http::fake([
        '*api.paddle.com/subscriptions/' . $subscription->paddle_id . '/cancel' => Http::response([
            'data' => [
                'status' => 'active',
                'scheduled_change' => [
                    'action' => 'cancel',
                    'effective_at' => $effectiveAt->toIso8601String(),
                ],
            ],
        ]),
    ]);

    $this->postJson(route('subscription.cancel'), ['reason' => 'too expensive'])
        ->assertOk()
        ->assertJsonPath('type', 'success')
        ->assertJsonPath('message', trans('messages.subscription.canceled'))
        ->assertJsonPath('ends_at', fn ($value) => is_string($value));

    // The customer keeps access: the row stays active with a future end date,
    // which is exactly what SubscriptionState reads as "canceling".
    $subscription->refresh();
    expect($subscription->status)->toBe('active')
        ->and($subscription->ends_at?->toIso8601String())->toBe($effectiveAt->toIso8601String());

    Http::assertSent(fn ($request) => $request->method() === 'POST'
        && str_contains($request->url(), 'subscriptions/' . $subscription->paddle_id . '/cancel')
        && data_get($request->data(), 'effective_from') === 'next_billing_period');
});

it('refuses to cancel when there is no subscription at all', function () {
    $this->actingAsUser($this->createUser());

    $this->postJson(route('subscription.cancel'))
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.no_active_subscription'));

    Http::assertNothingSent();
});

it('refuses to cancel an admin-granted subscription', function () {
    $user = $this->createUser();
    $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => AdminSubscriptionService::MANUAL_PREFIX . Str::random(8),
        'status' => 'active',
    ]);
    $user->flush();
    $this->actingAsUser($user);

    $this->postJson(route('subscription.cancel'))
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.no_active_subscription'));

    Http::assertNothingSent();
});

it('refuses to cancel a past due subscription, which Paddle would reject anyway', function () {
    $user = $this->createUser();
    $subscription = subscribeCustomer($user);
    $subscription->forceFill(['status' => 'past_due'])->save();
    $user->flush();
    $this->actingAsUser($user);

    // Paddle: "You can't make changes to a subscription if ... the subscription
    // status is past_due." Sending it anyway would return cancel_failed on every
    // retry, so the customer is routed to the payment-method flow instead.
    $this->postJson(route('subscription.cancel'))
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.no_active_subscription'));

    Http::assertNothingSent();
});

it('does not cancel twice when a cancellation is already scheduled', function () {
    $user = $this->createUser();
    $subscription = subscribeCustomer($user);
    $subscription->forceFill(['ends_at' => now()->addWeeks(2)])->save();
    $this->actingAsUser($user);

    $this->postJson(route('subscription.cancel'))
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.already_canceling'));

    Http::assertNothingSent();
});

it('reports a friendly error when Paddle rejects the cancellation', function () {
    $user = $this->createUser();
    $subscription = subscribeCustomer($user);
    $this->actingAsUser($user);

    Http::fake([
        '*api.paddle.com/*' => Http::response([
            'error' => ['code' => 'internal_error', 'detail' => 'nope'],
        ], 500),
    ]);

    $this->postJson(route('subscription.cancel'))
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.cancel_failed'));

    // A failed call must leave the local mirror untouched, otherwise the UI
    // would show an end date for a subscription Paddle still bills.
    expect($subscription->refresh()->ends_at)->toBeNull();
});

it('undoes a scheduled cancellation', function () {
    $user = $this->createUser();
    $subscription = subscribeCustomer($user);
    $subscription->forceFill(['ends_at' => now()->addWeeks(2)])->save();
    $this->actingAsUser($user);

    Http::fake([
        '*api.paddle.com/subscriptions/' . $subscription->paddle_id => Http::response([
            'data' => ['id' => $subscription->paddle_id, 'status' => 'active'],
        ]),
    ]);

    $this->postJson(route('subscription.resume'))
        ->assertOk()
        ->assertJsonPath('message', trans('messages.subscription.resumed'));

    expect($subscription->refresh()->ends_at)->toBeNull();

    Http::assertSent(fn ($request) => $request->method() === 'PATCH'
        && str_contains($request->url(), 'subscriptions/' . $subscription->paddle_id)
        && data_get($request->data(), 'scheduled_change') === null);
});

it('refuses to resume a subscription that is not being canceled', function () {
    $user = $this->createUser();
    subscribeCustomer($user);
    $this->actingAsUser($user);

    $this->postJson(route('subscription.resume'))
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.no_scheduled_cancellation'));

    Http::assertNothingSent();
});

it('refuses to resume once the paid period has already elapsed', function () {
    $user = $this->createUser();
    $subscription = subscribeCustomer($user);
    $subscription->forceFill(['ends_at' => now()->subDay()])->save();
    $this->actingAsUser($user);

    $this->postJson(route('subscription.resume'))
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.no_scheduled_cancellation'));

    Http::assertNothingSent();
});
