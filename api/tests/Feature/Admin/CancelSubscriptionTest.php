<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| Moderator-initiated cancellation
|--------------------------------------------------------------------------
|
| AdminController::cancelSubscription is the fallback used by support when a
| customer cannot cancel themselves. It reaches Paddle, so it must fail
| loudly-but-safely rather than 500 when Paddle rejects the call.
|
*/

/**
 * Cashier targets `sandbox-api.paddle.com` whenever `cashier.sandbox` is on —
 * which it is in `.env.example` — so a host-pinned stub silently misses and
 * Laravel lets the cancellation POST out to the real Paddle API. Match either
 * host and make any unstubbed call fail loudly instead of going over the wire.
 */
beforeEach(function () {
    Http::preventStrayRequests();
});

function cancellationModeratorAndSubscriber(string $status = 'active'): array
{
    Config::set('opnform.moderator_emails', ['mod@example.com']);
    $moderator = User::factory()->create(['email' => 'mod@example.com']);
    $user = User::factory()->create();

    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => $status,
    ]);

    return [$moderator, $user, $subscription];
}

it('schedules a Paddle cancellation at the end of the billing period', function () {
    [$moderator, $user, $subscription] = cancellationModeratorAndSubscriber();

    Http::fake([
        '*api.paddle.com/subscriptions/*/cancel' => Http::response([
            'data' => [
                'id' => $subscription->paddle_id,
                'status' => 'active',
                'scheduled_change' => [
                    'action' => 'cancel',
                    'effective_at' => now()->addDays(12)->toIso8601String(),
                ],
            ],
        ], 200),
    ]);

    $this->actingAs($moderator)
        ->patchJson('/moderator/cancellation-subscription', [
            'user_id' => $user->id,
            'subscription_id' => $subscription->id,
            'cancellation_reason' => 'Customer requested by email',
        ])
        ->assertOk()
        ->assertJsonPath('message', trans('messages.admin.subscription_cancelled'));

    Http::assertSent(fn ($request) => $request->method() === 'POST'
        && str_contains($request->url(), 'subscriptions/' . $subscription->paddle_id . '/cancel')
        && data_get($request->data(), 'effective_from') === 'next_billing_period');

    // Grace period: still entitled until ends_at passes.
    expect($subscription->fresh()->ends_at)->not->toBeNull();
    expect($user->fresh()->hasActiveDefaultSubscription())->toBeTrue();
});

it('returns 502 instead of a 500 when Paddle rejects the cancellation', function () {
    [$moderator, $user, $subscription] = cancellationModeratorAndSubscriber();

    Http::fake([
        '*api.paddle.com/*' => Http::response([
            'error' => ['code' => 'internal_error', 'detail' => 'Paddle is having a bad day'],
        ], 500),
    ]);

    $this->actingAs($moderator)
        ->patchJson('/moderator/cancellation-subscription', [
            'user_id' => $user->id,
            'subscription_id' => $subscription->id,
            'cancellation_reason' => 'Customer requested by email',
        ])
        ->assertStatus(502)
        ->assertJsonPath('type', 'error')
        ->assertJsonPath('message', trans('messages.admin.subscription_cancel_failed'));

    expect($subscription->fresh()->status)->toBe('active');
});

it('rejects a cancellation for an unknown user with a validation error', function () {
    [$moderator, , $subscription] = cancellationModeratorAndSubscriber();

    $this->actingAs($moderator)
        ->patchJson('/moderator/cancellation-subscription', [
            'user_id' => 999999,
            'subscription_id' => $subscription->id,
            'cancellation_reason' => 'typo in the user id',
        ])
        ->assertStatus(422);
});

it('refuses to cancel a subscription that is already canceled', function () {
    [$moderator, $user, $subscription] = cancellationModeratorAndSubscriber('canceled');

    $this->actingAs($moderator)
        ->patchJson('/moderator/cancellation-subscription', [
            'user_id' => $user->id,
            'subscription_id' => $subscription->id,
            'cancellation_reason' => 'double submit',
        ])
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.admin.subscription_not_active'));
});

it('refuses to cancel a subscription belonging to another user', function () {
    [$moderator, $user] = cancellationModeratorAndSubscriber();
    $other = User::factory()->create();
    $otherSubscription = $other->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => 'active',
    ]);

    $this->actingAs($moderator)
        ->patchJson('/moderator/cancellation-subscription', [
            'user_id' => $user->id,
            'subscription_id' => $otherSubscription->id,
            'cancellation_reason' => 'wrong subscription',
        ])
        ->assertStatus(404)
        ->assertJsonPath('message', trans('messages.admin.subscription_not_found'));
});

it('blocks non-moderators from cancelling subscriptions', function () {
    [, $user, $subscription] = cancellationModeratorAndSubscriber();

    $this->actingAs($user)
        ->patchJson('/moderator/cancellation-subscription', [
            'user_id' => $user->id,
            'subscription_id' => $subscription->id,
            'cancellation_reason' => 'self serve attempt',
        ])
        ->assertStatus(403);
});
