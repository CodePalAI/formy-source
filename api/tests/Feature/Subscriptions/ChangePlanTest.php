<?php

use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| Plan-change (swap) endpoint
|--------------------------------------------------------------------------
|
| Covers SubscriptionController::changePlan — the immediate, prorated
| Paddle swap used by the in-app "switch plan" flow (Phase 4 of the
| five-tier pricing rollout). Each test pins one guard so a regression
| narrows the search surface.
|
*/

/**
 * Attach an active `default` subscription whose plan line carries the given
 * family's configured price + product ids, so the tier resolver and the
 * no-op price guard both see a real, mapped plan line.
 */
function subscribeUserToFamily($user, string $family, string $interval = 'monthly'): void
{
    $productId = "prod_test_$family";
    $priceId = "pri_test_{$family}_{$interval}";
    config([
        "pricing.test.$family.product_id" => $productId,
        "pricing.test.$family.pricing.$interval" => $priceId,
    ]);

    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => $productId,
        'price_id' => $priceId,
        'status' => 'active',
        'quantity' => 1,
    ]);

    $user->flush();
}

it('rejects a plan change for a user without an active subscription', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->actingAsUser($user);

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'pro',
        'interval' => 'monthly',
    ])
        ->assertStatus(400)
        ->assertJsonPath('type', 'error')
        ->assertJsonPath('message', trans('messages.subscription.subscribe_first_for_change'));
});

it('validates the plan family against the configured paid families', function () {
    $user = $this->createUser();
    subscribeUserToFamily($user, 'lite');
    $workspace = $this->createUserWorkspace($user);
    $this->actingAsUser($user);

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'enterprise', // not a self-serve family
        'interval' => 'monthly',
    ])->assertStatus(422);
});

it('validates the billing interval', function () {
    $user = $this->createUser();
    subscribeUserToFamily($user, 'lite');
    $workspace = $this->createUserWorkspace($user);
    $this->actingAsUser($user);

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'pro',
        'interval' => 'weekly', // unsupported
    ])->assertStatus(422);
});

it('refuses a no-op swap to the plan the subscription is already on', function () {
    $user = $this->createUser();
    subscribeUserToFamily($user, 'pro', 'monthly');
    $workspace = $this->createUserWorkspace($user);
    $this->actingAsUser($user);

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'pro',
        'interval' => 'monthly',
    ])
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.already_on_plan'));
});

it('blocks a non-admin member from changing the workspace plan', function () {
    $owner = $this->createUser();
    subscribeUserToFamily($owner, 'lite');
    $workspace = $this->createUserWorkspace($owner);

    // A second, subscribed user who is NOT a member of the workspace.
    $outsider = $this->createUser();
    subscribeUserToFamily($outsider, 'lite');
    $this->actingAsUser($outsider);

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'pro',
        'interval' => 'monthly',
    ])
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.ask_admin_for_change'));
});

it('refuses a swap to a family whose price id is not configured', function () {
    $user = $this->createUser();
    subscribeUserToFamily($user, 'lite');
    $workspace = $this->createUserWorkspace($user);
    $this->actingAsUser($user);

    // Pro has a product id (so the family is valid) but no configured price
    // for this interval, so the swap target cannot be resolved.
    config(['pricing.test.pro.product_id' => 'prod_test_pro']);
    config(['pricing.test.pro.pricing.monthly' => null]);

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'pro',
        'interval' => 'monthly',
    ])
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.change_unavailable'));
});

it('treats a blank price id as unconfigured and reports the drift', function () {
    // An unset .env variable reads back as '' rather than null, which would
    // otherwise sail past a loose truthiness check and reach Paddle.
    $user = $this->createUser();
    subscribeUserToFamily($user, 'lite');
    $workspace = $this->createUserWorkspace($user);
    $this->actingAsUser($user);

    config(['pricing.test.pro.product_id' => 'prod_test_pro']);
    config(['pricing.test.pro.pricing.monthly' => '  ']);

    Log::shouldReceive('error')
        ->once()
        ->withArgs(fn ($message) => $message === 'Plan change blocked: no Paddle price configured');

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'pro',
        'interval' => 'monthly',
    ])
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.change_unavailable'));
});

it('issues an immediate prorated Paddle swap and flushes cached entitlements on success', function () {
    $user = $this->createUser();
    subscribeUserToFamily($user, 'lite', 'monthly');
    $workspace = $this->createUserWorkspace($user);
    $this->actingAsUser($user);

    // Configure the target Pro monthly price the swap will move to.
    config([
        'pricing.test.pro.product_id' => 'prod_test_pro',
        'pricing.test.pro.pricing.monthly' => 'pri_test_pro_monthly',
    ]);

    $subscription = $user->activeDefaultSubscription();

    // Host-agnostic: Cashier targets sandbox-api.paddle.com when
    // cashier.sandbox is on (the .env.example default), and a host-pinned stub
    // misses, letting the request out to the real Paddle API.
    Http::fake([
        '*api.paddle.com/subscriptions/' . $subscription->paddle_id => Http::response([
            'data' => ['id' => $subscription->paddle_id, 'status' => 'active'],
        ], 200),
    ]);

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'pro',
        'interval' => 'monthly',
    ])
        ->assertOk()
        ->assertJsonPath('type', 'success')
        ->assertJsonPath('message', trans('messages.subscription.plan_changed'));

    Http::assertSent(function ($request) use ($subscription) {
        return $request->method() === 'PATCH'
            && str_contains($request->url(), 'subscriptions/' . $subscription->paddle_id)
            && data_get($request->data(), 'proration_billing_mode') === 'prorated_immediately'
            && data_get($request->data(), 'items.0.price_id') === 'pri_test_pro_monthly'
            && (int) data_get($request->data(), 'items.0.quantity') === 1;
    });
});

it('changes the plan of a subscription still in its free trial without billing it', function () {
    // Paddle accepts only `do_not_bill` for a trialing subscription: the new
    // plan applies at once and is charged from the end of the trial.
    $user = $this->createUser();
    subscribeUserToFamily($user, 'lite', 'monthly');
    $workspace = $this->createUserWorkspace($user);
    $this->actingAsUser($user);
    config([
        'pricing.test.pro.product_id' => 'prod_test_pro',
        'pricing.test.pro.pricing.monthly' => 'pri_test_pro_monthly',
    ]);
    $subscription = $user->activeDefaultSubscription();
    $subscription->forceFill(['status' => 'trialing', 'trial_ends_at' => now()->addDays(10)])->save();
    $user->flush();

    Http::fake([
        '*api.paddle.com/subscriptions/' . $subscription->paddle_id => Http::response([
            'data' => ['id' => $subscription->paddle_id, 'status' => 'trialing'],
        ], 200),
    ]);

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'pro',
        'interval' => 'monthly',
    ])->assertOk();

    Http::assertSent(fn ($request) => $request->method() === 'PATCH'
        && data_get($request->data(), 'proration_billing_mode') === 'do_not_bill'
        && data_get($request->data(), 'items.0.price_id') === 'pri_test_pro_monthly');
});

it('treats the trial copy of a price as the plan it is when refusing a no-op swap', function () {
    $user = $this->createUser();
    $this->createUserWorkspace($user);
    config([
        'pricing.test.lite.product_id' => 'prod_test_lite',
        'pricing.test.lite.pricing.monthly' => 'pri_test_lite_monthly',
        'pricing.trial_prices.test.lite.monthly' => 'pri_test_lite_monthly_trial',
    ]);
    $subscription = $user->subscriptions()->create([
        'type' => 'default', 'paddle_id' => 'sub_' . Str::random(10), 'status' => 'trialing', 'trial_ends_at' => now()->addDays(10),
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test_lite', 'price_id' => 'pri_test_lite_monthly_trial', 'status' => 'trialing', 'quantity' => 1,
    ]);
    $user->flush();
    $workspace = $user->workspaces()->first();
    $this->actingAsUser($user);
    Http::fake();

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'lite',
        'interval' => 'monthly',
    ])->assertStatus(400)->assertJsonPath('message', trans('messages.subscription.already_on_plan'));

    Http::assertNothingSent();
});

it('refuses a swap while the subscription is winding down', function () {
    // Paddle would apply the new price immediately and still honour the
    // scheduled cancellation, i.e. charge for a plan that is about to lapse.
    $user = $this->createUser();
    subscribeUserToFamily($user, 'pro', 'monthly');
    $workspace = $this->createUserWorkspace($user);
    $user->activeDefaultSubscription()->forceFill(['ends_at' => now()->addMonth()])->save();
    $this->actingAsUser($user);

    config([
        'pricing.test.lite.product_id' => 'prod_test_lite',
        'pricing.test.lite.pricing.monthly' => 'pri_test_lite_monthly',
    ]);

    Http::preventStrayRequests();

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'lite',
        'interval' => 'monthly',
    ])
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.resume_before_change'));

    Http::assertNothingSent();
});

/*
|--------------------------------------------------------------------------
| Seat (extra_user) line on a swap
|--------------------------------------------------------------------------
|
| The 2026-08 ladder bundles more than one seat per tier (Basic 3, Pro 10).
| buildSwapItems used to subtract a hard-coded 1, so any workspace with more
| than one member was billed for seats the tier already includes — charged
| immediately, since swaps proration is `prorated_immediately`. Every other
| case in this file uses a single-member workspace, where `members - 1` and
| `members - included` both happen to be 0, so the bug was invisible.
|
*/

/**
 * Add `$count` extra members to the workspace so getActiveMembersCount()
 * (owner + colleagues) exceeds the tier's bundled seat allowance.
 */
function addWorkspaceMembers($test, $workspace, int $count): void
{
    for ($i = 0; $i < $count; $i++) {
        $member = $test->createUser();
        $member->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
    }
}

it('bills no extra seats while the team fits inside the tier seat bundle', function () {
    $user = $this->createUser();
    subscribeUserToFamily($user, 'lite', 'monthly');
    $workspace = $this->createUserWorkspace($user);
    // 3 active members (owner + 2) against Pro's bundle of 10.
    addWorkspaceMembers($this, $workspace, 2);
    $this->actingAsUser($user);

    config([
        'pricing.test.pro.product_id' => 'prod_test_pro',
        'pricing.test.pro.pricing.monthly' => 'pri_test_pro_monthly',
        'pricing.test.extra_user.pricing.monthly' => 'pri_test_extra_monthly',
    ]);

    expect((new \App\Service\UserHelper($user))->getActiveMembersCount())->toBe(3);
    expect(\App\Service\Plans\PlanPolicy::includedSeatsForTier('pro'))->toBe(10);

    $subscription = $user->activeDefaultSubscription();
    Http::fake([
        '*api.paddle.com/subscriptions/' . $subscription->paddle_id => Http::response([
            'data' => ['id' => $subscription->paddle_id, 'status' => 'active'],
        ], 200),
    ]);

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'pro',
        'interval' => 'monthly',
    ])->assertOk();

    Http::assertSent(function ($request) {
        $items = data_get($request->data(), 'items', []);

        // Plan line only: 3 members - 10 included = 0 billable seats.
        return $request->method() === 'PATCH'
            && count($items) === 1
            && data_get($items, '0.price_id') === 'pri_test_pro_monthly';
    });
});

it('bills only the seats beyond the target tier bundle', function () {
    $user = $this->createUser();
    subscribeUserToFamily($user, 'pro', 'monthly');
    $workspace = $this->createUserWorkspace($user);
    // 5 active members (owner + 4) against Basic's bundle of 3 => 2 billable.
    addWorkspaceMembers($this, $workspace, 4);
    $this->actingAsUser($user);

    config([
        'pricing.test.basic.product_id' => 'prod_test_basic',
        'pricing.test.basic.pricing.monthly' => 'pri_test_basic_monthly',
        'pricing.test.extra_user.pricing.monthly' => 'pri_test_extra_monthly',
    ]);

    expect((new \App\Service\UserHelper($user))->getActiveMembersCount())->toBe(5);
    expect(\App\Service\Plans\PlanPolicy::includedSeatsForTier('basic'))->toBe(3);

    $subscription = $user->activeDefaultSubscription();
    Http::fake([
        '*api.paddle.com/subscriptions/' . $subscription->paddle_id => Http::response([
            'data' => ['id' => $subscription->paddle_id, 'status' => 'active'],
        ], 200),
    ]);

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'basic',
        'interval' => 'monthly',
    ])->assertOk();

    Http::assertSent(function ($request) {
        $items = data_get($request->data(), 'items', []);

        return $request->method() === 'PATCH'
            && count($items) === 2
            && data_get($items, '0.price_id') === 'pri_test_basic_monthly'
            && data_get($items, '1.price_id') === 'pri_test_extra_monthly'
            // 5 members - 3 included. The old `- 1` maths would send 4.
            && (int) data_get($items, '1.quantity') === 2;
    });
});

it('keeps the seat line on the same interval as the plan line', function () {
    $user = $this->createUser();
    subscribeUserToFamily($user, 'basic', 'monthly');
    $workspace = $this->createUserWorkspace($user);
    addWorkspaceMembers($this, $workspace, 4);
    $this->actingAsUser($user);

    config([
        'pricing.test.basic.pricing.yearly' => 'pri_test_basic_yearly',
        'pricing.test.extra_user.pricing.monthly' => 'pri_test_extra_monthly',
        'pricing.test.extra_user.pricing.yearly' => 'pri_test_extra_yearly',
    ]);

    $subscription = $user->activeDefaultSubscription();
    Http::fake([
        '*api.paddle.com/subscriptions/' . $subscription->paddle_id => Http::response([
            'data' => ['id' => $subscription->paddle_id, 'status' => 'active'],
        ], 200),
    ]);

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'basic',
        'interval' => 'yearly',
    ])->assertOk();

    Http::assertSent(function ($request) {
        $items = data_get($request->data(), 'items', []);

        return data_get($items, '0.price_id') === 'pri_test_basic_yearly'
            && data_get($items, '1.price_id') === 'pri_test_extra_yearly'
            && (int) data_get($items, '1.quantity') === 2;
    });
});

it('blocks the swap instead of stripping paid seats when no extra_user price exists', function () {
    // Omitting the seat line would make Paddle drop the customer's existing
    // seats, silently giving away seats they are paying for.
    $user = $this->createUser();
    subscribeUserToFamily($user, 'pro', 'monthly');
    $workspace = $this->createUserWorkspace($user);
    addWorkspaceMembers($this, $workspace, 4);
    $this->actingAsUser($user);

    config([
        'pricing.test.basic.product_id' => 'prod_test_basic',
        'pricing.test.basic.pricing.monthly' => 'pri_test_basic_monthly',
        'pricing.test.extra_user.pricing.monthly' => null,
    ]);

    Http::preventStrayRequests();

    $this->postJson(route('subscription.change-plan'), [
        'workspace_id' => $workspace->id,
        'plan' => 'basic',
        'interval' => 'monthly',
    ])
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.change_unavailable'));

    Http::assertNothingSent();
});
