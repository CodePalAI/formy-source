<?php

namespace Tests\Feature\Admin;

use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use Illuminate\Support\Facades\Config;

it('lets an admin switch their own plan to pro and back to free', function () {
    Config::set('opnform.admin_emails', ['boss@example.com']);
    $admin = User::factory()->create(['email' => 'boss@example.com']);
    // is_pro is workspace-derived, so mirror production where the admin owns
    // a workspace; plan_tier alone resolves from the subscription regardless.
    createUserWorkspace($admin);

    expect($admin->plan_tier)->toBe('free');

    // Switch to Pro.
    $this->actingAs($admin)
        ->postJson('/moderator/self/plan-tier', ['tier' => 'pro'])
        ->assertSuccessful()
        ->assertJsonPath('plan_tier', 'pro')
        ->assertJsonPath('is_pro', true);

    $admin->flushCache();
    expect($admin->fresh()->plan_tier)->toBe('pro');

    // Switch back to Free.
    $this->actingAs($admin)
        ->postJson('/moderator/self/plan-tier', ['tier' => 'free'])
        ->assertSuccessful()
        ->assertJsonPath('plan_tier', 'free')
        ->assertJsonPath('is_pro', false);

    $admin->flushCache();
    expect($admin->fresh()->plan_tier)->toBe('free');
});

it('lets an admin switch their own plan to any paid tier', function () {
    Config::set('opnform.admin_emails', ['boss@example.com']);
    $admin = User::factory()->create(['email' => 'boss@example.com']);
    createUserWorkspace($admin);

    foreach (['lite', 'basic', 'pro', 'enterprise'] as $tier) {
        $this->actingAs($admin)
            ->postJson('/moderator/self/plan-tier', ['tier' => $tier])
            ->assertSuccessful()
            ->assertJsonPath('plan_tier', $tier);

        $admin->flushCache();
        expect($admin->fresh()->plan_tier)->toBe($tier);
        // Switching tiers re-stamps the single manual grant instead of
        // stacking a second subscription.
        expect($admin->fresh()->subscriptions()->count())->toBe(1);
    }
});

it('is idempotent when switching to a tier already held', function () {
    Config::set('opnform.admin_emails', ['boss@example.com']);
    $admin = User::factory()->create(['email' => 'boss@example.com']);

    $this->actingAs($admin)
        ->postJson('/moderator/self/plan-tier', ['tier' => 'pro'])
        ->assertSuccessful();
    $this->actingAs($admin)
        ->postJson('/moderator/self/plan-tier', ['tier' => 'pro'])
        ->assertSuccessful();

    // Only one manual subscription exists; the second call extended it.
    expect($admin->fresh()->subscriptions()->count())->toBe(1);
});

it('forbids a non-admin moderator from switching their own plan', function () {
    Config::set('opnform.moderator_emails', ['mod@example.com']);
    $moderator = User::factory()->create(['email' => 'mod@example.com']);

    $this->actingAs($moderator)
        ->postJson('/moderator/self/plan-tier', ['tier' => 'pro'])
        ->assertStatus(403);

    expect($moderator->fresh()->hasActiveDefaultSubscription())->toBeFalse();
});

it('rejects an unknown tier value', function () {
    Config::set('opnform.admin_emails', ['boss@example.com']);
    $admin = User::factory()->create(['email' => 'boss@example.com']);

    $this->actingAs($admin)
        ->postJson('/moderator/self/plan-tier', ['tier' => 'platinum'])
        ->assertStatus(422);
});

it('never cancels a genuine (non-manual) subscription when switching to free', function () {
    Config::set('opnform.admin_emails', ['boss@example.com']);
    $admin = User::factory()->create(['email' => 'boss@example.com']);
    $realSubscription = $admin->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_real_paddle_123',
        'status' => 'active',
        'trial_ends_at' => null,
        'ends_at' => null,
    ]);

    // Also stack a manual grant, then revoke via the endpoint.
    app(AdminSubscriptionService::class)->grantPro($admin, 90);

    $this->actingAs($admin)
        ->postJson('/moderator/self/plan-tier', ['tier' => 'free'])
        ->assertSuccessful();

    // The genuine subscription is untouched; only the manual grant was canceled.
    expect($realSubscription->fresh()->status)->toBe('active');
    expect(app(AdminSubscriptionService::class)->activeManualGrant($admin->fresh()))->toBeNull();
});
