<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

beforeEach(function () {
    Http::preventStrayRequests();
});

function discountModeratorAndUser(?string $status = 'active'): array
{
    Config::set('opnform.moderator_emails', ['mod@example.com']);
    $moderator = User::factory()->create(['email' => 'mod@example.com']);
    $user = User::factory()->create();
    $subscription = null;

    if ($status !== null) {
        $subscription = $user->subscriptions()->create([
            'type' => 'default',
            'paddle_id' => 'sub_' . Str::random(26),
            'status' => $status,
        ]);
    }

    return [$moderator, $user, $subscription];
}

it('returns 501 when the Paddle discount is not configured', function () {
    [$moderator, $user] = discountModeratorAndUser();
    Config::set('pricing.discount_id', null);
    Http::fake();

    $this->actingAs($moderator)
        ->patchJson('/moderator/apply-discount', [
            'user_id' => $user->id,
        ])
        ->assertStatus(501)
        ->assertJsonPath('message', trans('messages.admin.discount_not_configured'));

    Http::assertNothingSent();
});

it('requires an active or trialing Paddle subscription before applying the discount', function () {
    [$moderator, $user] = discountModeratorAndUser(null);
    Config::set('pricing.discount_id', 'dsc_nonprofit_student_50');
    Http::fake();

    $this->actingAs($moderator)
        ->patchJson('/moderator/apply-discount', [
            'user_id' => $user->id,
        ])
        ->assertStatus(422)
        ->assertJsonPath('message', trans('messages.admin.discount_requires_subscription'));

    Http::assertNothingSent();
});

it('applies the configured Paddle discount from the next billing period', function () {
    [$moderator, $user, $subscription] = discountModeratorAndUser('trialing');
    Config::set('pricing.discount_id', 'dsc_nonprofit_student_50');

    Http::fake([
        '*api.paddle.com/subscriptions/*' => Http::response([
            'data' => [
                'id' => $subscription->paddle_id,
                'status' => 'trialing',
                'discount' => [
                    'id' => 'dsc_nonprofit_student_50',
                ],
            ],
        ], 200),
    ]);

    $this->actingAs($moderator)
        ->patchJson('/moderator/apply-discount', [
            'user_id' => $user->id,
        ])
        ->assertOk()
        ->assertJsonPath('message', trans('messages.admin.discount_applied'));

    Http::assertSent(fn ($request) => $request->method() === 'PATCH'
        && str_contains($request->url(), 'subscriptions/' . $subscription->paddle_id)
        && data_get($request->data(), 'discount.id') === 'dsc_nonprofit_student_50'
        && data_get($request->data(), 'discount.effective_from') === 'next_billing_period'
        && data_get($request->data(), 'proration_billing_mode') === 'do_not_bill');
});

it('returns 502 when Paddle rejects the discount update', function () {
    [$moderator, $user] = discountModeratorAndUser();
    Config::set('pricing.discount_id', 'dsc_nonprofit_student_50');

    Http::fake([
        '*api.paddle.com/*' => Http::response([
            'error' => ['code' => 'internal_error', 'detail' => 'Paddle is unavailable'],
        ], 500),
    ]);

    $this->actingAs($moderator)
        ->patchJson('/moderator/apply-discount', [
            'user_id' => $user->id,
        ])
        ->assertStatus(502)
        ->assertJsonPath('type', 'error')
        ->assertJsonPath('message', trans('messages.admin.discount_apply_failed'));
});

it('blocks non-moderators from applying discounts', function () {
    [, $user] = discountModeratorAndUser();
    Config::set('pricing.discount_id', 'dsc_nonprofit_student_50');

    $this->actingAs($user)
        ->patchJson('/moderator/apply-discount', [
            'user_id' => $user->id,
        ])
        ->assertStatus(403);
});
