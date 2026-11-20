<?php

namespace Tests\Feature\Admin;

use App\Mail\ProGrantEndedEmail;
use App\Mail\ProGrantExpiringSoonEmail;
use App\Mail\ProGrantOfferEmail;
use App\Models\Billing\ProGrantOffer;
use App\Models\User;
use App\Service\Admin\GrantDuration;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Mail;

function setupModeratorAndUser(): array
{
    Config::set('opnform.moderator_emails', ['mod@example.com']);
    $moderator = User::factory()->create(['email' => 'mod@example.com']);
    $user = User::factory()->create();

    return [$moderator, $user];
}

/**
 * Post a grant offer with the shape the backoffice sends.
 */
function offerPayload(User $user, array $overrides = []): array
{
    return array_merge([
        'user_id' => $user->id,
        'tier' => 'pro',
        'duration_amount' => 1,
        'duration_unit' => 'month',
    ], $overrides);
}

it('emails a pending offer without granting anything yet', function () {
    Mail::fake();
    [$moderator, $user] = setupModeratorAndUser();

    $this->actingAs($moderator)
        ->postJson('/moderator/grant-plan-subscription', offerPayload($user))
        ->assertSuccessful();

    $offer = ProGrantOffer::where('user_id', $user->id)->first();
    expect($offer)->not->toBeNull();
    expect($offer->status)->toBe(ProGrantOffer::STATUS_PENDING);
    expect($offer->tier)->toBe('pro');
    expect($offer->duration_amount)->toBe(1);
    expect($offer->duration_unit)->toBe('month');
    // The legacy day count stays in sync for the callers that still read it.
    expect($offer->number_of_days)->toBeGreaterThanOrEqual(28);
    expect($offer->number_of_days)->toBeLessThanOrEqual(31);

    // No subscription is created until the user accepts.
    expect($user->fresh()->hasActiveDefaultSubscription())->toBeFalse();

    Mail::assertSent(ProGrantOfferEmail::class, fn ($mail) => $mail->hasTo($user->email));
});

it('caps the acceptance window at three days regardless of the caller', function () {
    Mail::fake();
    [$moderator, $user] = setupModeratorAndUser();

    // A caller trying to buy itself a longer window must not be able to.
    $this->actingAs($moderator)
        ->postJson('/moderator/grant-plan-subscription', offerPayload($user, ['offer_valid_days' => 90]))
        ->assertSuccessful();

    $offer = ProGrantOffer::where('user_id', $user->id)->firstOrFail();

    expect(ProGrantOffer::OFFER_VALID_DAYS)->toBe(3);
    expect((int) round(Carbon::now()->diffInDays($offer->offer_expires_at, true)))->toBe(3);
});

it('offers every grantable tier, not just Pro', function (string $tier) {
    Mail::fake();
    [$moderator, $user] = setupModeratorAndUser();

    $this->actingAs($moderator)
        ->postJson('/moderator/grant-plan-subscription', offerPayload($user, ['tier' => $tier]))
        ->assertSuccessful();

    $offer = ProGrantOffer::where('user_id', $user->id)->firstOrFail();
    expect($offer->tier)->toBe($tier);

    $this->postJson("/pro-offers/{$offer->token}/accept")->assertSuccessful();

    expect($user->fresh()->plan_tier)->toBe($tier);
})->with(['lite', 'basic', 'pro', 'enterprise']);

it('rejects a tier that cannot be granted', function () {
    Mail::fake();
    [$moderator, $user] = setupModeratorAndUser();

    // `free` is the absence of a grant, not a grant of its own.
    $this->actingAs($moderator)
        ->postJson('/moderator/grant-plan-subscription', offerPayload($user, ['tier' => 'free']))
        ->assertStatus(422);

    $this->actingAs($moderator)
        ->postJson('/moderator/grant-plan-subscription', offerPayload($user, ['tier' => 'platinum']))
        ->assertStatus(422);

    Mail::assertNothingSent();
});

it('rejects a duration longer than the per-unit ceiling', function () {
    Mail::fake();
    [$moderator, $user] = setupModeratorAndUser();

    $this->actingAs($moderator)
        ->postJson('/moderator/grant-plan-subscription', offerPayload($user, [
            'duration_amount' => 120,
            'duration_unit' => 'month',
        ]))
        ->assertStatus(422);

    expect(ProGrantOffer::where('user_id', $user->id)->count())->toBe(0);
    Mail::assertNothingSent();
});

it('refuses to offer a plan to an admin', function () {
    Mail::fake();
    Config::set('opnform.moderator_emails', ['mod@example.com']);
    Config::set('opnform.admin_emails', ['boss@example.com']);
    $moderator = User::factory()->create(['email' => 'mod@example.com']);
    $admin = User::factory()->create(['email' => 'boss@example.com']);

    $this->actingAs($moderator)
        ->postJson('/moderator/grant-plan-subscription', offerPayload($admin))
        ->assertStatus(400);

    Mail::assertNothingSent();
});

it('activates the offered plan when the user accepts via token', function () {
    Mail::fake();
    [$moderator, $user] = setupModeratorAndUser();

    $this->actingAs($moderator)
        ->postJson('/moderator/grant-plan-subscription', offerPayload($user))
        ->assertSuccessful();

    $offer = ProGrantOffer::where('user_id', $user->id)->firstOrFail();

    // Public accept endpoint (token is the credential, no auth).
    $this->postJson("/pro-offers/{$offer->token}/accept")
        ->assertSuccessful()
        ->assertJsonPath('offer.tier', 'pro');

    $offer->refresh();
    expect($offer->status)->toBe(ProGrantOffer::STATUS_ACCEPTED);
    expect($offer->subscription_id)->not->toBeNull();
    expect($offer->access_ends_at)->not->toBeNull();

    $fresh = $user->fresh();
    expect($fresh->hasActiveDefaultSubscription())->toBeTrue();
    // The grant must resolve to the Pro tier specifically — not fall through
    // the unmapped-default subscription path to Unlimited (enterprise).
    expect($fresh->plan_tier)->toBe('pro');
    expect($fresh->hasActiveEnterpriseSubscription())->toBeFalse();
});

it('measures a month as a calendar month, not thirty days', function () {
    Mail::fake();
    [$moderator, $user] = setupModeratorAndUser();

    // 31 January + "one month" has to land on 28 February, not 2 March.
    Carbon::setTestNow(Carbon::parse('2026-01-31 09:00:00'));

    $this->actingAs($moderator)
        ->postJson('/moderator/grant-plan-subscription', offerPayload($user))
        ->assertSuccessful();

    $offer = ProGrantOffer::where('user_id', $user->id)->firstOrFail();
    $this->postJson("/pro-offers/{$offer->token}/accept")->assertSuccessful();

    expect($offer->fresh()->access_ends_at->toDateString())->toBe('2026-02-28');

    Carbon::setTestNow();
});

it('surfaces the active grant on the user payload', function () {
    Mail::fake();
    [$moderator, $user] = setupModeratorAndUser();

    expect($user->fresh()->active_plan_grant)->toBeNull();

    $this->actingAs($moderator)
        ->postJson('/moderator/grant-plan-subscription', offerPayload($user, ['tier' => 'basic']))
        ->assertSuccessful();

    $offer = ProGrantOffer::where('user_id', $user->id)->firstOrFail();
    $this->postJson("/pro-offers/{$offer->token}/accept")->assertSuccessful();

    $user->flushCache();
    $grant = $user->fresh()->active_plan_grant;

    expect($grant)->not->toBeNull();
    expect($grant['tier'])->toBe('basic');
    expect($grant['ends_at'])->not->toBeNull();
    expect($grant['days_left'])->toBeGreaterThan(20);
});

it('rejects accepting an offer whose deadline has passed', function () {
    [$moderator, $user] = setupModeratorAndUser();

    $offer = ProGrantOffer::create([
        'user_id' => $user->id,
        'tier' => 'pro',
        'number_of_days' => 30,
        'duration_amount' => 1,
        'duration_unit' => 'month',
        'token' => ProGrantOffer::generateToken(),
        'status' => ProGrantOffer::STATUS_PENDING,
        'offer_expires_at' => Carbon::now()->subDay(),
    ]);

    $this->postJson("/pro-offers/{$offer->token}/accept")
        ->assertStatus(410);

    $offer->refresh();
    expect($offer->status)->toBe(ProGrantOffer::STATUS_EXPIRED);
    expect($user->fresh()->hasActiveDefaultSubscription())->toBeFalse();
});

it('sends an expiring-soon reminder then an ended email through the lifecycle command', function () {
    Mail::fake();
    [$moderator, $user] = setupModeratorAndUser();

    // Accepted offer whose access ends in 2 days -> due for a reminder.
    $offer = ProGrantOffer::create([
        'user_id' => $user->id,
        'tier' => 'basic',
        'number_of_days' => 30,
        'duration_amount' => 1,
        'duration_unit' => 'month',
        'token' => ProGrantOffer::generateToken(),
        'status' => ProGrantOffer::STATUS_ACCEPTED,
        'offer_expires_at' => Carbon::now()->subDays(28),
        'accepted_at' => Carbon::now()->subDays(28),
        'access_ends_at' => Carbon::now()->addDays(2),
    ]);

    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    $offer->refresh();
    expect($offer->reminder_sent_at)->not->toBeNull();
    // The reminder has to name the plan that is lapsing, not a hardcoded "Pro".
    Mail::assertSent(
        ProGrantExpiringSoonEmail::class,
        fn ($mail) => $mail->hasTo($user->email) && $mail->planName === PlanPolicy::tierLabel('basic'),
    );

    // Now push access end into the past -> should wind down and email.
    $sub = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'manual_' . \Illuminate\Support\Str::uuid(),
        'status' => 'active',
        'ends_at' => Carbon::now()->subDay(),
    ]);
    $offer->forceFill([
        'access_ends_at' => Carbon::now()->subDay(),
        'subscription_id' => $sub->id,
    ])->save();

    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    $offer->refresh();
    expect($offer->status)->toBe(ProGrantOffer::STATUS_ENDED);
    expect($sub->fresh()->status)->toBe('canceled');
    Mail::assertSent(
        ProGrantEndedEmail::class,
        fn ($mail) => $mail->hasTo($user->email) && $mail->planName === PlanPolicy::tierLabel('basic'),
    );
});

it('winds down a superseded offer silently without cancelling an extended grant', function () {
    Mail::fake();
    [$moderator, $user] = setupModeratorAndUser();

    // A later offer extended the same subscription, so the subscription is
    // still active well into the future...
    $sub = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'manual_' . \Illuminate\Support\Str::uuid(),
        'status' => 'active',
        'ends_at' => Carbon::now()->addDays(20),
    ]);

    // ...but this earlier offer's own window has already elapsed.
    $offer = ProGrantOffer::create([
        'user_id' => $user->id,
        'tier' => 'pro',
        'number_of_days' => 30,
        'duration_amount' => 30,
        'duration_unit' => 'day',
        'token' => ProGrantOffer::generateToken(),
        'status' => ProGrantOffer::STATUS_ACCEPTED,
        'offer_expires_at' => Carbon::now()->subDays(28),
        'accepted_at' => Carbon::now()->subDays(28),
        'access_ends_at' => Carbon::now()->subDay(),
        'subscription_id' => $sub->id,
    ]);

    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    $offer->refresh();
    expect($offer->status)->toBe(ProGrantOffer::STATUS_ENDED);
    // The still-valid subscription must NOT be cancelled, and no "ended" email.
    expect($sub->fresh()->status)->toBe('active');
    expect($offer->ended_email_sent_at)->toBeNull();
    Mail::assertNotSent(ProGrantEndedEmail::class);
});

it('grants once when the same offer is accepted concurrently', function () {
    [$moderator, $user] = setupModeratorAndUser();

    $offer = ProGrantOffer::create([
        'user_id' => $user->id,
        'tier' => 'pro',
        'number_of_days' => 30,
        'duration_amount' => 30,
        'duration_unit' => 'day',
        'token' => ProGrantOffer::generateToken(),
        'status' => ProGrantOffer::STATUS_PENDING,
        'offer_expires_at' => Carbon::now()->addDays(3),
    ]);

    // The accept endpoint is public and unserialized: two tabs, a client retry
    // or a raw double POST each load the offer while it is still `pending` and
    // then call the service. Model the interleaving by handing the service two
    // instances that were both read before either one wrote.
    $first = ProGrantOffer::findOrFail($offer->id);
    $second = ProGrantOffer::findOrFail($offer->id);

    $service = app(\App\Service\Admin\AdminSubscriptionService::class);
    $service->acceptOffer($first);
    $service->acceptOffer($second);

    // Exactly one manual grant, not two, and — critically — the grant must be
    // worth the 30 days the offer promised, not 60. `grantTier` extends an
    // existing active manual grant, so a second accept that is not stopped by an
    // atomic claim silently doubles the free access window.
    expect($user->subscriptions()->count())->toBe(1);
    expect($offer->fresh()->access_ends_at->diffInDays(Carbon::now(), true))
        ->toBeLessThan(31);
    expect($user->subscriptions()->first()->ends_at->diffInDays(Carbon::now(), true))
        ->toBeLessThan(31);

    $offer->refresh();
    expect($offer->status)->toBe(ProGrantOffer::STATUS_ACCEPTED);
    expect($offer->subscription_id)->toBe($user->subscriptions()->first()->id);
    expect($user->fresh()->plan_tier)->toBe('pro');
});

it('switches an existing grant to a new tier instead of stacking a second one', function () {
    Mail::fake();
    [$moderator, $user] = setupModeratorAndUser();

    $service = app(\App\Service\Admin\AdminSubscriptionService::class);
    $service->grantTier($user, 'lite', GrantDuration::days(30));
    $user->flushCache();
    expect($user->fresh()->plan_tier)->toBe('lite');

    $service->grantTier($user, 'enterprise', GrantDuration::make(2, 'week'));
    $user->flushCache();

    expect($user->subscriptions()->count())->toBe(1);
    expect($user->fresh()->plan_tier)->toBe('enterprise');
});

it('returns the user to their previous entitlement when the grant lapses', function () {
    [$moderator, $user] = setupModeratorAndUser();

    $service = app(\App\Service\Admin\AdminSubscriptionService::class);
    $service->grantTier($user, 'pro', GrantDuration::days(14));
    $user->flushCache();
    expect($user->fresh()->plan_tier)->toBe('pro');

    // Fast-forward past the end of the grant and run the daily command.
    Carbon::setTestNow(Carbon::now()->addDays(15));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    $user->flushCache();

    $fresh = $user->fresh();
    expect($fresh->hasActiveDefaultSubscription())->toBeFalse();
    expect($fresh->plan_tier)->toBe('free');
    expect($fresh->active_plan_grant)->toBeNull();

    Carbon::setTestNow();
});
