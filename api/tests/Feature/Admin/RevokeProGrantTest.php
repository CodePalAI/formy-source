<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;

it('revokes a manual Pro grant and drops the user back to free', function () {
    $user = User::factory()->create();
    app(AdminSubscriptionService::class)->grantPro($user, 90);
    $user->flushCache();

    expect($user->fresh()->plan_tier)->toBe('pro');

    $this->artisan('pro-grant:revoke', [
        'user_email' => $user->email,
        '--force' => true,
    ])->assertSuccessful();

    $fresh = $user->fresh();
    expect($fresh->hasActiveDefaultSubscription())->toBeFalse();
    expect($fresh->plan_tier)->toBe('free');
});

it('refuses to modify an admin user without --allow-admin', function () {
    \Illuminate\Support\Facades\Config::set('opnform.admin_emails', ['boss@example.com']);
    $admin = User::factory()->create(['email' => 'boss@example.com']);
    app(AdminSubscriptionService::class)->grantPro($admin, 90);
    $admin->flushCache();

    $this->artisan('pro-grant:revoke', [
        'user_email' => $admin->email,
        '--force' => true,
    ])->assertFailed();

    // Grant untouched.
    expect($admin->fresh()->hasActiveDefaultSubscription())->toBeTrue();
});

it('revokes for an admin user when --allow-admin is passed', function () {
    \Illuminate\Support\Facades\Config::set('opnform.admin_emails', ['boss@example.com']);
    $admin = User::factory()->create(['email' => 'boss@example.com']);
    app(AdminSubscriptionService::class)->grantPro($admin, 90);
    $admin->flushCache();

    expect($admin->fresh()->plan_tier)->toBe('pro');

    $this->artisan('pro-grant:revoke', [
        'user_email' => $admin->email,
        '--force' => true,
        '--allow-admin' => true,
    ])->assertSuccessful();

    $fresh = $admin->fresh();
    expect($fresh->hasActiveDefaultSubscription())->toBeFalse();
    expect($fresh->plan_tier)->toBe('free');
});

it('is a no-op success when the user has no manual grant', function () {
    $user = User::factory()->create();

    $this->artisan('pro-grant:revoke', [
        'user_email' => $user->email,
        '--force' => true,
    ])->assertSuccessful();

    expect($user->fresh()->plan_tier)->toBe('free');
});

it('never touches a genuine (non-manual) subscription', function () {
    $user = User::factory()->create();
    $realSubscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_real_paddle_123',
        'status' => 'active',
        'trial_ends_at' => null,
        'ends_at' => null,
    ]);

    $this->artisan('pro-grant:revoke', [
        'user_email' => $user->email,
        '--force' => true,
    ])->assertSuccessful();

    expect($realSubscription->fresh()->status)->toBe('active');
});

it('fails when the user does not exist', function () {
    $this->artisan('pro-grant:revoke', [
        'user_email' => 'nobody@example.com',
        '--force' => true,
    ])->assertFailed();
});
