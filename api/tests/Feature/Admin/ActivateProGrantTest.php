<?php

namespace Tests\Feature\Admin;

use App\Models\Billing\ProGrantOffer;
use App\Models\User;
use Illuminate\Support\Carbon;

it('force-activates a Pro grant for a user and resolves to the pro tier', function () {
    $user = User::factory()->create();

    expect($user->plan_tier)->toBe('free');

    $this->artisan('pro-grant:activate', [
        'user_email' => $user->email,
        'days' => 90,
        '--force' => true,
    ])->assertSuccessful();

    $fresh = $user->fresh();
    expect($fresh->hasActiveDefaultSubscription())->toBeTrue();
    expect($fresh->plan_tier)->toBe('pro');
    expect($fresh->hasActiveEnterpriseSubscription())->toBeFalse();

    $subscription = $fresh->activeDefaultSubscription();
    expect($subscription->ends_at->isBetween(Carbon::now()->addDays(89), Carbon::now()->addDays(91)))->toBeTrue();
});

it('marks a pending offer accepted when force-activated', function () {
    $user = User::factory()->create();
    $offer = $user->proGrantOffers()->create([
        'number_of_days' => 90,
        'token' => ProGrantOffer::generateToken(),
        'status' => ProGrantOffer::STATUS_PENDING,
        'offer_expires_at' => Carbon::now()->addDays(14),
    ]);

    $this->artisan('pro-grant:activate', [
        'user_email' => $user->email,
        'days' => 90,
        '--force' => true,
    ])->assertSuccessful();

    $offer->refresh();
    expect($offer->status)->toBe(ProGrantOffer::STATUS_ACCEPTED);
    expect($offer->subscription_id)->not->toBeNull();
    expect($offer->access_ends_at)->not->toBeNull();
});

it('is idempotent and extends rather than duplicating the grant', function () {
    $user = User::factory()->create();

    $this->artisan('pro-grant:activate', [
        'user_email' => $user->email,
        'days' => 30,
        '--force' => true,
    ])->assertSuccessful();

    $this->artisan('pro-grant:activate', [
        'user_email' => $user->email,
        'days' => 30,
        '--force' => true,
    ])->assertSuccessful();

    // Only one manual subscription exists; the second run extended it.
    expect($user->fresh()->subscriptions()->count())->toBe(1);
});

it('refuses to grant Pro to an admin user', function () {
    \Illuminate\Support\Facades\Config::set('opnform.admin_emails', ['boss@example.com']);
    $admin = User::factory()->create(['email' => 'boss@example.com']);

    $this->artisan('pro-grant:activate', [
        'user_email' => $admin->email,
        '--force' => true,
    ])->assertFailed();

    expect($admin->fresh()->hasActiveDefaultSubscription())->toBeFalse();
});

it('grants Pro to an admin user when --allow-admin is passed', function () {
    \Illuminate\Support\Facades\Config::set('opnform.admin_emails', ['boss@example.com']);
    $admin = User::factory()->create(['email' => 'boss@example.com']);

    expect($admin->plan_tier)->toBe('free');

    $this->artisan('pro-grant:activate', [
        'user_email' => $admin->email,
        'days' => 90,
        '--force' => true,
        '--allow-admin' => true,
    ])->assertSuccessful();

    $fresh = $admin->fresh();
    expect($fresh->hasActiveDefaultSubscription())->toBeTrue();
    expect($fresh->plan_tier)->toBe('pro');
});

it('fails when the user does not exist', function () {
    $this->artisan('pro-grant:activate', [
        'user_email' => 'nobody@example.com',
        '--force' => true,
    ])->assertFailed();
});
