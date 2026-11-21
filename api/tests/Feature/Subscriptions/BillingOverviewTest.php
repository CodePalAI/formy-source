<?php

use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Http;

beforeEach(function () {
    Http::preventStrayRequests();
});

function createBillingTransaction(User $user, array $attributes = [])
{
    return $user->transactions()->create(array_merge([
        'paddle_id' => 'txn_' . str_repeat('a', 26),
        'paddle_subscription_id' => null,
        'invoice_number' => 'INV-2026-001',
        'status' => 'completed',
        'total' => '4900',
        'tax' => '747',
        'currency' => 'ILS',
        'billed_at' => now(),
    ], $attributes));
}

it('returns a billing and usage overview for a free customer', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $workspace->forceFill([
        'name' => 'Main workspace',
        'storage_used_bytes' => 12_500_000,
    ])->save();
    $this->createForm($user, $workspace, ['visibility' => 'public']);
    $this->createForm($user, $workspace, ['visibility' => 'public']);
    $this->createForm($user, $workspace, ['visibility' => 'draft']);
    $paidMember = $this->createUserOnTier('pro');
    $paidMember->workspaces()->attach($workspace->id, ['role' => User::ROLE_USER]);

    $otherOwner = $this->createUser();
    $memberWorkspace = $this->createUserWorkspace($otherOwner);
    $user->workspaces()->attach($memberWorkspace->id, ['role' => User::ROLE_USER]);
    $this->createForm($otherOwner, $memberWorkspace, ['visibility' => 'public']);

    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('customer.has_customer', false)
        ->assertJsonPath('subscription.tier', 'free')
        ->assertJsonPath('subscription.status', 'free')
        ->assertJsonPath('subscription.can_manage_billing', false)
        ->assertJsonPath('usage.totals.workspaces', 1)
        ->assertJsonPath('usage.totals.active_forms', 2)
        ->assertJsonPath('usage.totals.storage_used_bytes', 12_500_000)
        ->assertJsonPath('usage.workspaces.0.name', 'Main workspace')
        ->assertJsonPath('usage.workspaces.0.plan_tier', 'free')
        ->assertJsonPath('usage.workspaces.0.metrics.active_forms.used', 2)
        ->assertJsonPath('usage.workspaces.0.metrics.active_forms.limit', null)
        ->assertJsonPath('usage.account.signed_submissions.limit', 5)
        ->assertJsonPath('usage.account.signed_submissions.window', 'month')
        ->assertJsonPath('usage.account.ai_generations.limit', 10)
        ->assertJsonPath('usage.account.ai_generations.window', 'month')
        ->assertJsonPath('usage.workspaces.0.metrics.storage.limit', 50_000_000)
        // Seats are account-wide: the bundle comes from the tier and Paddle
        // bills on members summed across every workspace the owner touches.
        // Pairing that bundle with one workspace's headcount understated the
        // billable extras, so the meter lives under `account` only.
        ->assertJsonMissingPath('usage.workspaces.0.metrics.members')
        ->assertJsonMissingPath('usage.totals.members')
        ->assertJsonPath('usage.account.members.used', 3)
        ->assertJsonPath('usage.account.members.included', 1)
        ->assertJsonPath('usage.account.members.billed_extra', 2)
        ->assertJsonMissingPath('usage.workspaces.0.metrics.signed_submissions')
        ->assertJsonMissingPath('usage.totals.signed_submissions')
        ->assertJsonCount(0, 'transactions');
});

it('reports the pooled signature meter once, not once per workspace', function () {
    // The pooled counter is account-wide. Repeating it under every workspace —
    // or summing it into the totals — multiplies the customer's real usage by
    // their workspace count and is the exact defect pooling was meant to fix.
    config(['formy.pricing_enabled' => true]);

    $user = $this->createUserOnTier('basic');
    $first = $this->createUserWorkspace($user);
    $second = $this->createUserWorkspace($user);

    foreach ([$first, $second] as $workspace) {
        $form = $this->createForm($user, $workspace, ['visibility' => 'public']);
        \App\Models\Forms\FormSubmission::forceCreate([
            'form_id' => $form->id,
            'data' => [],
            'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED,
            'is_signed' => true,
        ]);
    }

    $this->actingAsUser($user);

    $response = $this->getJson(route('subscription.overview'))->assertOk();

    // Two signatures in total across the account, not two per workspace.
    $response->assertJsonPath('usage.account.signed_submissions.used', 2);
    $response->assertJsonPath('usage.account.signed_submissions.limit', 150);

    foreach ($response->json('usage.workspaces') as $workspace) {
        expect($workspace['metrics'])->not->toHaveKey('signed_submissions');
    }

    expect($response->json('usage.totals'))->not->toHaveKey('signed_submissions');
});

it('tells the customer when the signed-document allowance resets', function () {
    // "How many responses do I have left, and until when?" needs a date, not
    // "the start of the billing period". The server owns the window, so it
    // reports the reset instant from the same policy that enforces the cap.
    $this->travelTo(\Illuminate\Support\Carbon::parse('2026-10-08 09:00:00', 'UTC'));

    $free = $this->createUser();
    $this->createUserWorkspace($free);
    $this->actingAsUser($free);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('usage.account.signed_submissions.window', 'month')
        ->assertJsonPath('usage.account.signed_submissions.window_end', '2026-11-01T00:00:00+00:00');
});

it('reports the paid allowance reset at the end of the billing period', function () {
    config(['formy.pricing_enabled' => true]);
    $paid = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($paid);
    $this->actingAsUser($paid);

    $usage = $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->json('usage.account.signed_submissions');

    expect($usage['window_end'])
        ->toBe(\App\Service\Plans\PlanPolicy::signedSubmissionsWindowEnd($workspace)->toIso8601String())
        ->and(\Illuminate\Support\Carbon::parse($usage['window_end'])->isAfter(now()))->toBeTrue()
        ->and(\Illuminate\Support\Carbon::parse($usage['window_end'])->isAfter(\Illuminate\Support\Carbon::parse($usage['window_start'])))->toBeTrue();
});

it('adds managed committed storage once using one batch over only administered workspaces', function () {
    $owner = $this->createUserOnTier('pro');
    $first = $this->createUserWorkspace($owner);
    $second = $this->createUserWorkspace($owner);
    $foreign = $this->createUserWorkspace($this->createUser());
    $owner->workspaces()->attach($foreign->id, ['role' => User::ROLE_USER]);
    $first->forceFill(['name' => 'First', 'storage_used_bytes' => 100])->save();
    $second->forceFill(['name' => 'Second', 'storage_used_bytes' => 200])->save();
    foreach ([[$first->id, 5], [$second->id, 15], [$foreign->id, 9000], [999999, 99000]] as [$id, $committed]) {
        \Illuminate\Support\Facades\DB::table('submission_file_budgets')->insert([
            'workspace_id' => $id, 'committed_bytes' => $committed, 'pending_bytes' => 9999,
        ]);
    }
    $this->actingAsUser($owner);
    $queries = [];
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$queries) {
        if (str_contains($query->sql, 'submission_file_budgets')) {
            $queries[] = $query;
        }
    });
    $this->getJson(route('subscription.overview'))->assertOk()
        ->assertJsonPath('usage.totals.storage_used_bytes', 320)
        ->assertJsonPath('usage.workspaces.0.metrics.storage.used', 105)
        ->assertJsonPath('usage.workspaces.1.metrics.storage.used', 215)
        ->assertJsonCount(2, 'usage.workspaces');
    expect($queries)->toHaveCount(1)->and($queries[0]->bindings)->toBe([$first->id, $second->id])
        ->and($first->fresh()->storage_used_bytes)->toBe(100);
});

it('returns the paid plan cadence and locally synced transactions', function () {
    $user = $this->createUserOnTier('basic');
    $subscription = $user->activeDefaultSubscription();
    $item = $subscription->items()->firstOrFail();
    config(['pricing.test.basic.pricing.yearly' => $item->price_id]);

    $user->customer()->create([
        'paddle_id' => 'ctm_billing_overview',
        'name' => 'Billing Name',
        'email' => 'billing@example.test',
    ]);
    createBillingTransaction($user);
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('customer.has_customer', true)
        ->assertJsonPath('customer.name', 'Billing Name')
        ->assertJsonPath('subscription.tier', 'basic')
        ->assertJsonPath('subscription.status', 'active')
        ->assertJsonPath('subscription.source', 'paddle')
        ->assertJsonPath('subscription.interval', 'yearly')
        ->assertJsonPath('subscription.paused_at', null)
        ->assertJsonPath('subscription.can_manage_billing', true)
        ->assertJsonPath('transactions.0.invoice_number', 'INV-2026-001')
        ->assertJsonPath('transactions.0.total', 4900)
        ->assertJsonPath('transactions.0.currency', 'ILS')
        ->assertJsonPath('transactions.0.can_download_invoice', true);
});

it('reports an active Paddle subscription even when the customer also has a lifetime license', function () {
    $user = $this->createUserOnTier('basic');
    $user->licenses()->create([
        'license_key' => Str::random(32),
        'license_provider' => 'appsumo',
        'status' => \App\Models\License::STATUS_ACTIVE,
        'meta' => ['tier' => 1],
    ]);
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.source', 'paddle')
        ->assertJsonPath('subscription.status', 'active')
        ->assertJsonPath('subscription.started_at', fn ($value) => is_string($value));
});

it('does not apply an old canceled subscription timeline to a lifetime license', function () {
    $user = $this->createAppSumoLicensedUser();
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_canceled_history',
        'status' => 'canceled',
        'ends_at' => now()->subMonth(),
    ]);
    $subscription->forceFill(['created_at' => now()->subYear()])->save();
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.source', 'license')
        ->assertJsonPath('subscription.status', 'active')
        ->assertJsonPath('subscription.started_at', null)
        ->assertJsonPath('subscription.ends_at', null);
});

it('derives a scheduled cancellation from the subscription end date', function () {
    $user = $this->createUserOnTier('basic');
    $subscription = $user->activeDefaultSubscription();
    $subscription->forceFill(['ends_at' => now()->addMonth()])->save();
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.source', 'paddle')
        ->assertJsonPath('subscription.status', 'canceling')
        ->assertJsonPath('subscription.ends_at', fn ($value) => is_string($value));
});

it('returns a fresh invoice URL for an owned transaction', function () {
    $user = $this->createUser();
    $transaction = createBillingTransaction($user);
    $this->actingAsUser($user);

    Http::fake([
        '*api.paddle.com/transactions/*/invoice' => Http::response([
            'data' => ['url' => 'https://invoice-service.paddle.com/invoice.pdf'],
        ]),
    ]);

    $this->getJson(route('subscription.transaction-invoice', $transaction->paddle_id))
        ->assertOk()
        ->assertJsonPath('invoice_url', 'https://invoice-service.paddle.com/invoice.pdf');

    Http::assertSent(fn ($request) => str_ends_with(
        $request->url(),
        "/transactions/{$transaction->paddle_id}/invoice"
    ));
});

it('does not expose another customers invoice', function () {
    $owner = $this->createUser();
    $transaction = createBillingTransaction($owner);
    $this->actingAsUser($this->createUser());

    $this->getJson(route('subscription.transaction-invoice', $transaction->paddle_id))
        ->assertNotFound();

    Http::assertNothingSent();
});

it('does not call Paddle for a transaction without an invoice', function () {
    $user = $this->createUser();
    $transaction = createBillingTransaction($user, [
        'paddle_id' => 'txn_' . str_repeat('b', 26),
        'invoice_number' => null,
    ]);
    $this->actingAsUser($user);

    $this->getJson(route('subscription.transaction-invoice', $transaction->paddle_id))
        ->assertStatus(422)
        ->assertJsonPath('message', trans('messages.subscription.invoice_not_available'));

    Http::assertNothingSent();
});

it('returns a friendly error when Paddle cannot prepare an invoice', function () {
    $user = $this->createUser();
    $transaction = createBillingTransaction($user, [
        'paddle_id' => 'txn_' . str_repeat('c', 26),
    ]);
    $this->actingAsUser($user);

    Http::fake([
        '*api.paddle.com/*' => Http::response([
            'error' => ['code' => 'internal_error', 'detail' => 'Invoice unavailable'],
        ], 500),
    ]);

    $this->getJson(route('subscription.transaction-invoice', $transaction->paddle_id))
        ->assertStatus(502)
        ->assertJsonPath('message', trans('messages.subscription.invoice_unavailable'));
});

it('rejects an unsafe invoice URL returned by Paddle', function () {
    $user = $this->createUser();
    $transaction = createBillingTransaction($user, [
        'paddle_id' => 'txn_' . str_repeat('d', 26),
    ]);
    $this->actingAsUser($user);

    Http::fake([
        '*api.paddle.com/*' => Http::response([
            'data' => ['url' => 'http://invoice-service.paddle.com/invoice.pdf'],
        ]),
    ]);

    $this->getJson(route('subscription.transaction-invoice', $transaction->paddle_id))
        ->assertStatus(502)
        ->assertJsonPath('message', trans('messages.subscription.invoice_unavailable'));
});

it('requires authentication for billing records', function () {
    $this->getJson(route('subscription.overview'))->assertUnauthorized();
    $this->getJson(route('subscription.transaction-invoice', 'txn_' . str_repeat('e', 26)))
        ->assertUnauthorized();
});

/*
|--------------------------------------------------------------------------
| Plan-management capabilities
|--------------------------------------------------------------------------
|
| The settings screen decides which buttons to render purely from these
| flags, so each one is pinned against the shape of subscription it is meant
| to describe. Getting them wrong shows the customer an action the API would
| refuse — the exact failure the tab was rebuilt to remove.
|
*/

it('exposes the self-serve family, price and plan actions for a paying customer', function () {
    $user = $this->createUser();
    config([
        'pricing.test.pro.product_id' => 'prod_test_pro',
        'pricing.test.pro.pricing.monthly' => 'pri_test_pro_monthly',
    ]);
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test_pro',
        'price_id' => 'pri_test_pro_monthly',
        'status' => 'active',
        'quantity' => 1,
    ]);
    $user->flush();
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.family', 'pro')
        ->assertJsonPath('subscription.price.tier', 'pro')
        ->assertJsonPath('subscription.price.interval', 'month')
        // Minor units: 179 ILS a month is 17900 agorot.
        ->assertJsonPath('subscription.price.amount', 17900)
        ->assertJsonPath('subscription.price.currency', 'ILS')
        ->assertJsonPath('subscription.plan_action', 'self_serve')
        ->assertJsonPath('subscription.can_change_plan', true)
        ->assertJsonPath('subscription.can_cancel', true)
        ->assertJsonPath('subscription.can_resume', false);
});

it('offers resume instead of cancel while a cancellation is scheduled', function () {
    $user = $this->createUser();
    config([
        'pricing.test.lite.product_id' => 'prod_test_lite',
        'pricing.test.lite.pricing.monthly' => 'pri_test_lite_monthly',
    ]);
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => 'active',
        'ends_at' => now()->addMonth(),
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test_lite',
        'price_id' => 'pri_test_lite_monthly',
        'status' => 'active',
        'quantity' => 1,
    ]);
    $user->flush();
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.status', 'canceling')
        ->assertJsonPath('subscription.family', 'lite')
        // Not swappable while it is winding down: a swap would bill the new
        // plan now and still lapse at ends_at, so resume comes first.
        ->assertJsonPath('subscription.plan_action', 'none')
        ->assertJsonPath('subscription.can_change_plan', false)
        ->assertJsonPath('subscription.can_cancel', false)
        ->assertJsonPath('subscription.can_resume', true);
});

it('offers a past due customer no self-serve action, because Paddle rejects every change on one', function () {
    $user = $this->createUser();
    config([
        'pricing.test.lite.product_id' => 'prod_test_lite',
        'pricing.test.lite.pricing.monthly' => 'pri_test_lite_monthly',
    ]);
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => 'past_due',
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test_lite',
        'price_id' => 'pri_test_lite_monthly',
        'status' => 'active',
        'quantity' => 1,
    ]);
    $user->flush();
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.status', 'past_due')
        ->assertJsonPath('subscription.plan_action', 'support')
        // changePlan resolves an active/trialing subscription only, so
        // advertising a swap here would hand the customer a dead button.
        ->assertJsonPath('subscription.can_change_plan', false)
        // Paddle refuses to cancel a past_due subscription too, so the only
        // honest route is the payment-method flow.
        ->assertJsonPath('subscription.can_cancel', false)
        ->assertJsonPath('subscription.can_resume', false);
});

it('counts the metered seat line alongside the plan price so a team sees what it really pays', function () {
    $user = $this->createUser();
    config([
        'pricing.test.pro.product_id' => 'prod_test_pro',
        'pricing.test.pro.pricing.monthly' => 'pri_test_pro_monthly',
        'pricing.test.extra_user.pricing.monthly' => 'pri_test_seat_monthly',
    ]);
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test_pro',
        'price_id' => 'pri_test_pro_monthly',
        'status' => 'active',
        'quantity' => 1,
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test_extra_user',
        'price_id' => 'pri_test_seat_monthly',
        'status' => 'active',
        'quantity' => 3,
    ]);
    $user->flush();
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.price.tier', 'pro')
        ->assertJsonPath('subscription.price.extra_seats', 3);
});

it('reports no extra seats for a solo subscription', function () {
    $user = $this->createUser();
    config([
        'pricing.test.lite.product_id' => 'prod_test_lite',
        'pricing.test.lite.pricing.monthly' => 'pri_test_lite_monthly',
        'pricing.test.extra_user.pricing.monthly' => 'pri_test_seat_monthly',
    ]);
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test_lite',
        'price_id' => 'pri_test_lite_monthly',
        'status' => 'active',
        'quantity' => 1,
    ]);
    $user->flush();
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.price.extra_seats', 0);
});

it('routes admin-granted plans to support rather than to a self-serve action', function () {
    $user = $this->createUser();
    $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => \App\Service\Admin\AdminSubscriptionService::MANUAL_PREFIX . Str::random(8),
        'status' => 'active',
    ]);
    $user->flush();
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.source', 'grant')
        ->assertJsonPath('subscription.plan_action', 'support')
        ->assertJsonPath('subscription.family', null)
        ->assertJsonPath('subscription.price', null)
        ->assertJsonPath('subscription.can_change_plan', false)
        ->assertJsonPath('subscription.can_cancel', false)
        ->assertJsonPath('subscription.can_resume', false);
});

it('offers no self-serve plan actions on a lifetime license', function () {
    $user = $this->createAppSumoLicensedUser();
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.source', 'license')
        ->assertJsonPath('subscription.plan_action', 'support')
        ->assertJsonPath('subscription.family', null)
        ->assertJsonPath('subscription.can_change_plan', false)
        ->assertJsonPath('subscription.can_cancel', false);
});

it('offers no self-serve plan actions on an enterprise contract', function () {
    $user = $this->createEnterpriseUser();
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.source', 'enterprise')
        ->assertJsonPath('subscription.plan_action', 'support')
        ->assertJsonPath('subscription.family', null)
        ->assertJsonPath('subscription.can_change_plan', false)
        ->assertJsonPath('subscription.can_cancel', false);
});

it('routes a legacy plan that maps to no catalog price to support, not to a second checkout', function () {
    $user = $this->createUser();
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => 'active',
    ]);
    // A pre-tiering product id: still billed by Paddle, but it matches no
    // configured family, so there is no price to swap between.
    $subscription->items()->create([
        'product_id' => 'prod_legacy_unmapped',
        'price_id' => 'pri_legacy_unmapped',
        'status' => 'active',
        'quantity' => 1,
    ]);
    $user->flush();
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.source', 'paddle')
        ->assertJsonPath('subscription.family', null)
        // Sending this customer to checkout would leave them paying twice.
        ->assertJsonPath('subscription.plan_action', 'support')
        ->assertJsonPath('subscription.can_change_plan', false)
        // Leaving is still self-serve.
        ->assertJsonPath('subscription.can_cancel', true);
});

it('lets a lapsed customer buy again', function () {
    $user = $this->createUser();
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => 'canceled',
        'ends_at' => now()->subMonth(),
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test_lite',
        'price_id' => 'pri_test_lite_monthly',
        'status' => 'active',
        'quantity' => 1,
    ]);
    $user->flush();
    $this->actingAsUser($user);

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.plan_action', 'checkout')
        ->assertJsonPath('subscription.can_change_plan', false)
        ->assertJsonPath('subscription.can_cancel', false)
        ->assertJsonPath('subscription.can_resume', false);
});

it('offers no plan actions to a free customer', function () {
    $this->actingAsUser($this->createUser());

    $this->getJson(route('subscription.overview'))
        ->assertOk()
        ->assertJsonPath('subscription.plan_action', 'checkout')
        ->assertJsonPath('subscription.family', null)
        ->assertJsonPath('subscription.price', null)
        ->assertJsonPath('subscription.can_change_plan', false)
        ->assertJsonPath('subscription.can_cancel', false)
        ->assertJsonPath('subscription.can_resume', false);
});
