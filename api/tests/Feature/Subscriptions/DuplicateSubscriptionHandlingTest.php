<?php

use App\Http\Controllers\SubscriptionController;
use App\Http\Middleware\IsNotSubscribed;
use App\Http\Middleware\IsSubscribed;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

function createDefaultSubscriptionForTest($user, string $status)
{
    return $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => (string) Str::uuid(),
        'status' => $status,
    ]);
}

it('keeps user subscribed when newest subscription is canceled but an older one is active', function () {
    $user = $this->createUser();
    createDefaultSubscriptionForTest($user, 'active');
    createDefaultSubscriptionForTest($user, 'canceled');

    $user = $user->fresh();

    expect($user->hasActiveDefaultSubscription())->toBeTrue();
    expect($user->is_subscribed)->toBeTrue();
});

it('selects newest active trialing subscription while ignoring canceled rows', function () {
    $user = $this->createUser();

    $olderActive = createDefaultSubscriptionForTest($user, 'active');
    $newerActive = createDefaultSubscriptionForTest($user, 'active');
    createDefaultSubscriptionForTest($user, 'canceled');

    $selected = $user->fresh()->activeDefaultSubscription();

    expect($selected)->not->toBeNull();
    expect($selected->id)->toBe($newerActive->id);
    expect($selected->id)->not->toBe($olderActive->id);
});

it('treats trialing subscriptions as active for entitlement checks', function () {
    $user = $this->createUser();
    createDefaultSubscriptionForTest($user, 'trialing');

    $user = $user->fresh();

    expect($user->hasActiveDefaultSubscription())->toBeTrue();
    expect($user->is_subscribed)->toBeTrue();
});

it('does not treat canceled subscriptions as active', function () {
    $user = $this->createUser();
    createDefaultSubscriptionForTest($user, 'canceled');

    $user = $user->fresh();

    expect($user->hasActiveDefaultSubscription())->toBeFalse();
    expect($user->activeDefaultSubscription())->toBeNull();
});

it('keeps a past due subscription entitled while Paddle retries the payment', function () {
    $user = $this->createUser();
    createDefaultSubscriptionForTest($user, 'canceled');
    $pastDue = createDefaultSubscriptionForTest($user, 'past_due');

    $user = $user->fresh();

    expect($user->hasActiveDefaultSubscription())->toBeTrue();
    expect($user->activeDefaultSubscription()?->is($pastDue))->toBeTrue();
    expect($user->is_subscribed)->toBeTrue();
});

it('ignores non-default active subscriptions for default entitlement checks', function () {
    $user = $this->createUser();
    $user->subscriptions()->create([
        'type' => 'extra_user',
        'paddle_id' => (string) Str::uuid(),
        'status' => 'active',
    ]);

    $user = $user->fresh();

    expect($user->hasActiveDefaultSubscription())->toBeFalse();
    expect($user->activeDefaultSubscription())->toBeNull();
});

it('allows subscribed middleware access when at least one active subscription exists', function () {
    $user = $this->createUser();
    createDefaultSubscriptionForTest($user, 'active');
    createDefaultSubscriptionForTest($user, 'canceled');

    $request = Request::create('/subscription-test', 'GET', [], [], [], [
        'HTTP_ACCEPT' => 'application/json',
    ]);
    $request->setUserResolver(fn () => $user->fresh());

    $response = app(IsSubscribed::class)->handle($request, fn () => response()->json(['ok' => true]));

    expect($response->status())->toBe(200);
    expect($response->getData(true)['ok'])->toBeTrue();
});

it('blocks not subscribed middleware when at least one active subscription exists', function () {
    $user = $this->createUser();
    createDefaultSubscriptionForTest($user, 'active');
    createDefaultSubscriptionForTest($user, 'canceled');

    $request = Request::create('/subscription-test', 'GET', [], [], [], [
        'HTTP_ACCEPT' => 'application/json',
    ]);
    $request->setUserResolver(fn () => $user->fresh());

    $response = app(IsNotSubscribed::class)->handle($request, fn () => response()->json(['ok' => true]));

    expect($response->status())->toBe(401);
});

it('blocks checkout when a user already has an active subscription', function () {
    $user = $this->createUser();
    createDefaultSubscriptionForTest($user, 'active');
    $this->actingAsUser($user);

    $response = $this->postJson(route('subscription.checkout-bootstrap', [
        'subscription' => SubscriptionController::PRO_SUBSCRIPTION_NAME,
        'plan' => 'monthly',
    ]));

    $response->assertStatus(400)->assertJson([
        'type' => 'error',
        'message' => 'You already have an active subscription.',
    ]);
});

it('returns a translated 502 instead of a 500 when Paddle rejects customer creation', function () {
    config(['pricing.test.pro.pricing.monthly' => 'pri_test_monthly']);

    $user = $this->createUser();
    expect($user->customer)->toBeNull();
    $this->actingAsUser($user);

    // Paddle answers non-2xx (e.g. an API key whose scope excludes customers),
    // which Cashier surfaces as a PaddleException out of createAsCustomer().
    Http::fake([
        '*/customers' => Http::response([
            'error' => [
                'type' => 'request_error',
                'code' => 'forbidden',
                'detail' => "You aren't permitted to perform this request.",
            ],
        ], 403),
    ]);

    $response = $this->postJson(route('subscription.checkout-bootstrap', [
        'subscription' => SubscriptionController::PRO_SUBSCRIPTION_NAME,
        'plan' => 'monthly',
    ]));

    $response->assertStatus(502)->assertJson([
        'type' => 'error',
        'message' => 'We could not start your checkout right now. Please try again in a moment, and contact support if the problem persists.',
    ]);

    // Paddle's raw wording must not reach the customer.
    expect($response->json('message'))->not->toContain('permitted');

    // The lock has to be released, or the user is locked out of retrying.
    $lock = Cache::lock(
        'subscription_checkout:' . $user->id . ':' . SubscriptionController::PRO_SUBSCRIPTION_NAME,
        15
    );
    expect($lock->get())->toBeTrue();
    $lock->release();
});

it('blocks checkout while another checkout creation is already in progress', function () {
    $user = $this->createUser();
    $this->actingAsUser($user);

    $lock = Cache::lock(
        'subscription_checkout:' . $user->id . ':' . SubscriptionController::PRO_SUBSCRIPTION_NAME,
        15
    );
    expect($lock->get())->toBeTrue();

    try {
        $response = $this->postJson(route('subscription.checkout-bootstrap', [
            'subscription' => SubscriptionController::PRO_SUBSCRIPTION_NAME,
            'plan' => 'monthly',
        ]));

        $response->assertStatus(429)->assertJson([
            'type' => 'error',
            'message' => 'A checkout session is already being created. Please retry in a few seconds.',
        ]);
    } finally {
        $lock->release();
    }
});

it('returns Paddle.js checkout config for authenticated users', function () {
    config([
        'cashier.client_side_token' => 'test_public_token',
        'cashier.sandbox' => true,
    ]);

    $this->actingAsUser();

    $this->getJson(route('subscription.paddle-config'))
        ->assertOk()
        ->assertJson([
            'type' => 'success',
            'client_side_token' => 'test_public_token',
            'environment' => 'sandbox',
        ]);
});

it('returns trusted Paddle bootstrap data without creating an API transaction', function () {
    config([
        'cashier.currency' => 'ILS',
        'cashier.sandbox' => false,
        'cashier.client_side_token' => 'live_test_public_token',
        'pricing.test.pro.pricing.monthly' => 'pri_test_monthly',
    ]);

    $user = $this->createUser();
    $user->customer()->create([
        'paddle_id' => 'ctm_test_customer',
        'name' => $user->name,
        'email' => $user->email,
    ]);
    $this->actingAsUser($user);

    Http::fake();

    $response = $this->postJson(route('subscription.checkout-bootstrap', [
        'subscription' => SubscriptionController::PRO_SUBSCRIPTION_NAME,
        'plan' => 'monthly',
    ]), [
        'source_surface' => 'pricing_page',
        'gate' => 'pricing_page_cta',
    ], [
        'x-formy-marketing-consent' => 'granted',
    ])->assertOk()->assertJson([
        'type' => 'success',
        'client_side_token' => 'live_test_public_token',
        'environment' => 'production',
        'price_id' => 'pri_test_monthly',
        'customer_id' => 'ctm_test_customer',
        'custom_data' => [
            'app' => 'formy',
            'user_id' => (string) $user->id,
            'subscription_type' => 'default',
            'plan_family' => 'pro',
            'plan' => 'monthly',
            'source_surface' => 'pricing_page',
            'gate' => 'pricing_page_cta',
            'checkout_variant' => 'one-page',
            'marketing_consent' => 'granted',
        ],
        'marketing_event' => [
            'name' => 'InitiateCheckout',
            'data' => [
                'content_name' => 'Pro subscription',
                'content_category' => 'subscription',
                'content_ids' => ['pro'],
                'currency' => 'ILS',
                'value' => 179,
                'plan_family' => 'pro',
                'billing_interval' => 'monthly',
                'source_surface' => 'pricing_page',
                'gate' => 'pricing_page_cta',
            ],
        ],
    ]);

    expect($response->json('marketing_event.id'))->toStartWith('checkout:');

    Http::assertNothingSent();
});

it('coerces unrecognized checkout attribution instead of failing the checkout', function () {
    config(['pricing.test.pro.pricing.monthly' => 'pri_test_monthly']);

    $user = $this->createUser();
    $user->customer()->create([
        'paddle_id' => 'ctm_test_customer',
        'name' => $user->name,
        'email' => $user->email,
    ]);
    $this->actingAsUser($user);

    Http::fake();

    // Attribution is analytics metadata echoed into Paddle custom_data. An
    // unknown label must never reach Paddle, but it must never block the
    // payment either -- rejecting it with a 422 once killed every upgrade from
    // Settings -> Billing and the homepage pricing cards.
    $this->postJson(route('subscription.checkout-bootstrap', [
        'subscription' => SubscriptionController::PRO_SUBSCRIPTION_NAME,
        'plan' => 'monthly',
    ]), [
        'source_surface' => 'forged_source',
        'gate' => 'forged_gate',
    ])->assertOk()->assertJson([
        'custom_data' => [
            'source_surface' => SubscriptionController::DEFAULT_CHECKOUT_SOURCE_SURFACE,
            'gate' => SubscriptionController::DEFAULT_CHECKOUT_GATE,
        ],
    ]);
});

/**
 * Every attribution pair the front-end can actually emit has to survive the
 * round trip. The previous test hand-built only whitelisted values, so two
 * surfaces shipped that the API rejected outright and nothing noticed.
 *
 * Producers: components/pricing/Tiers.vue (via pages/pricing.vue and
 * components/landing/LandingProofPricing.vue), components/users/settings/Billing.vue,
 * components/pages/pricing/PricingTable.vue, composables/usePlanLimitUpgrade.js,
 * lib/auth/post-auth-destination.js and the pages/redirect/checkout.vue defaults.
 */
it('accepts every checkout attribution pair the front-end emits', function (string $sourceSurface, string $gate) {
    config(['pricing.test.pro.pricing.monthly' => 'pri_test_monthly']);

    $user = $this->createUser();
    $user->customer()->create([
        'paddle_id' => 'ctm_test_customer',
        'name' => $user->name,
        'email' => $user->email,
    ]);
    $this->actingAsUser($user);

    Http::fake();

    $this->postJson(route('subscription.checkout-bootstrap', [
        'subscription' => SubscriptionController::PRO_SUBSCRIPTION_NAME,
        'plan' => 'monthly',
    ]), [
        'source_surface' => $sourceSurface,
        'gate' => $gate,
    ])->assertOk()->assertJson([
        'custom_data' => [
            'source_surface' => $sourceSurface,
            'gate' => $gate,
        ],
    ]);
})->with([
    'pricing page' => ['pricing_page', 'pricing_page_cta'],
    'homepage pricing cards' => ['home_pricing', 'home_pricing_cta'],
    'settings billing' => ['billing_settings', 'billing_settings'],
    'plan limit' => ['plan_limit', 'plan_limit'],
    'checkout page defaults' => ['upgrade_modal', 'subscription_modal'],
]);

it('returns recovery config only for an owned Formy web checkout', function () {
    config([
        'cashier.client_side_token' => 'live_test_public_token',
        'cashier.sandbox' => false,
        'pricing.test.basic.pricing.yearly' => 'pri_test_basic_yearly',
    ]);
    $user = $this->createUser();
    $user->customer()->create([
        'paddle_id' => 'ctm_formy_owner',
        'name' => $user->name,
        'email' => $user->email,
    ]);
    $this->actingAsUser($user);
    $transactionId = 'txn_' . str_repeat('a', 26);

    Http::fake([
        'https://api.paddle.com/transactions/' . $transactionId => Http::response([
            'data' => [
                'id' => $transactionId,
                'origin' => 'web',
                'status' => 'ready',
                'collection_mode' => 'automatic',
                'customer_id' => 'ctm_formy_owner',
                'items' => [['price' => ['id' => 'pri_test_basic_yearly']]],
                'custom_data' => [
                    'app' => 'formy',
                    'user_id' => (string) $user->id,
                    'plan_family' => 'basic',
                    'plan' => 'yearly',
                ],
            ],
        ], 200),
    ]);

    $this->postJson(route('subscription.checkout-recovery-bootstrap'), [
        'transaction_id' => $transactionId,
    ])->assertOk()->assertJson([
        'type' => 'success',
        'client_side_token' => 'live_test_public_token',
        'environment' => 'production',
        'transaction_id' => $transactionId,
        'flow' => 'new_subscription_recovery',
        'plan_family' => 'basic',
        'plan' => 'yearly',
    ])->assertJsonMissing([
        'customer_id' => 'ctm_formy_owner',
    ]);
});

it('recovers an owned legacy checkout only from an exact configured Formy price', function () {
    config([
        'cashier.client_side_token' => 'live_test_public_token',
        'cashier.sandbox' => false,
        'pricing.test.basic.pricing.monthly' => 'pri_formy_basic_monthly',
    ]);
    $user = $this->createUser();
    $user->customer()->create([
        'paddle_id' => 'ctm_formy_owner',
        'name' => $user->name,
        'email' => $user->email,
    ]);
    $this->actingAsUser($user);
    $transactionId = 'txn_' . str_repeat('h', 26);

    Http::fake([
        'https://api.paddle.com/transactions/' . $transactionId => Http::response([
            'data' => [
                'id' => $transactionId,
                'origin' => 'web',
                'status' => 'ready',
                'collection_mode' => 'automatic',
                'customer_id' => 'ctm_formy_owner',
                'custom_data' => [],
                'items' => [['price' => ['id' => 'pri_formy_basic_monthly']]],
            ],
        ], 200),
    ]);

    $this->postJson(route('subscription.checkout-recovery-bootstrap'), [
        'transaction_id' => $transactionId,
    ])->assertOk()->assertJson([
        'transaction_id' => $transactionId,
        'flow' => 'new_subscription_recovery',
        'plan_family' => 'basic',
        'plan' => 'monthly',
    ]);
});

it('rejects foreign, unowned, ambiguous, manual, API-origin, and completed recovery transactions identically', function () {
    $user = $this->createUser();
    $user->customer()->create([
        'paddle_id' => 'ctm_formy_owner',
        'name' => $user->name,
        'email' => $user->email,
    ]);
    $this->actingAsUser($user);

    $codepalTransactionId = 'txn_' . str_repeat('b', 26);
    $otherCustomerTransactionId = 'txn_' . str_repeat('c', 26);
    $apiTransactionId = 'txn_' . str_repeat('d', 26);
    $completedTransactionId = 'txn_' . str_repeat('e', 26);
    $manualTransactionId = 'txn_' . str_repeat('i', 26);
    $ambiguousTransactionId = 'txn_' . str_repeat('j', 26);
    $transactions = [
        $codepalTransactionId => ['origin' => 'web', 'status' => 'ready', 'collection_mode' => 'automatic', 'customer_id' => 'ctm_formy_owner', 'custom_data' => ['app' => 'codepal']],
        $otherCustomerTransactionId => ['origin' => 'web', 'status' => 'ready', 'collection_mode' => 'automatic', 'customer_id' => 'ctm_someone_else', 'custom_data' => ['app' => 'formy']],
        $apiTransactionId => ['origin' => 'api', 'status' => 'ready', 'collection_mode' => 'automatic', 'customer_id' => 'ctm_formy_owner', 'custom_data' => ['app' => 'formy']],
        $completedTransactionId => ['origin' => 'web', 'status' => 'completed', 'collection_mode' => 'automatic', 'customer_id' => 'ctm_formy_owner', 'custom_data' => ['app' => 'formy']],
        $manualTransactionId => ['origin' => 'web', 'status' => 'ready', 'collection_mode' => 'manual', 'customer_id' => 'ctm_formy_owner', 'custom_data' => ['app' => 'formy']],
        $ambiguousTransactionId => ['origin' => 'web', 'status' => 'ready', 'collection_mode' => 'automatic', 'customer_id' => 'ctm_formy_owner', 'custom_data' => [], 'items' => [['price' => ['id' => 'pri_other_product']]]],
    ];

    Http::fake(function ($request) use ($transactions) {
        $transactionId = basename(parse_url($request->url(), PHP_URL_PATH));
        return Http::response([
            'data' => ['id' => $transactionId, ...$transactions[$transactionId]],
        ], 200);
    });

    foreach (array_keys($transactions) as $transactionId) {
        $this->postJson(route('subscription.checkout-recovery-bootstrap'), [
            'transaction_id' => $transactionId,
        ])->assertNotFound()->assertJson([
            'type' => 'error',
            'message' => 'This checkout link is invalid or is no longer available.',
        ]);
    }
});

it('rejects recovery before calling Paddle when no billing customer exists', function () {
    $this->actingAsUser($this->createUser());
    Http::fake();

    $this->postJson(route('subscription.checkout-recovery-bootstrap'), [
        'transaction_id' => 'txn_' . str_repeat('k', 26),
    ])->assertNotFound()->assertJson([
        'type' => 'error',
        'message' => 'This checkout link is invalid or is no longer available.',
    ]);

    Http::assertNothingSent();
});

it('does not expose Paddle API errors through recovery', function () {
    config(['cashier.sandbox' => false]);
    $user = $this->createUser();
    $user->customer()->create([
        'paddle_id' => 'ctm_formy_owner',
        'name' => $user->name,
        'email' => $user->email,
    ]);
    $this->actingAsUser($user);
    $transactionId = 'txn_' . str_repeat('m', 26);

    Http::fake([
        'https://api.paddle.com/transactions/' . $transactionId => Http::response([
            'error' => [
                'detail' => 'Transaction does not exist',
                'type' => 'request_error',
            ],
        ], 404),
    ]);

    $this->postJson(route('subscription.checkout-recovery-bootstrap'), [
        'transaction_id' => $transactionId,
    ])->assertNotFound()->assertJson([
        'type' => 'error',
        'message' => 'This checkout link is invalid or is no longer available.',
    ])->assertJsonMissing([
        'detail' => 'Transaction does not exist',
    ]);
});

it('rejects stale purchase recovery after a subscription became active', function () {
    config([
        'cashier.client_side_token' => 'live_test_public_token',
        'cashier.sandbox' => false,
        'pricing.test.basic.pricing.monthly' => 'pri_test_basic_monthly',
    ]);
    $user = $this->createUser();
    $user->customer()->create([
        'paddle_id' => 'ctm_formy_owner',
        'name' => $user->name,
        'email' => $user->email,
    ]);
    createDefaultSubscriptionForTest($user, 'active');
    $this->actingAsUser($user);
    $transactionId = 'txn_' . str_repeat('f', 26);

    Http::fake([
        'https://api.paddle.com/transactions/' . $transactionId => Http::response([
            'data' => [
                'id' => $transactionId,
                'origin' => 'web',
                'status' => 'ready',
                'collection_mode' => 'automatic',
                'customer_id' => 'ctm_formy_owner',
                'items' => [['price' => ['id' => 'pri_test_basic_monthly']]],
                'custom_data' => [
                    'app' => 'formy',
                    'user_id' => (string) $user->id,
                    'plan_family' => 'basic',
                    'plan' => 'monthly',
                ],
            ],
        ], 200),
    ]);

    $this->postJson(route('subscription.checkout-recovery-bootstrap'), [
        'transaction_id' => $transactionId,
    ])->assertNotFound();
});

it('allows payment-method maintenance for an existing past-due subscription', function () {
    config([
        'cashier.client_side_token' => 'live_test_public_token',
        'cashier.sandbox' => false,
    ]);
    $user = $this->createUser();
    $user->customer()->create([
        'paddle_id' => 'ctm_formy_owner',
        'name' => $user->name,
        'email' => $user->email,
    ]);
    createDefaultSubscriptionForTest($user, 'past_due');
    $this->actingAsUser($user);
    $transactionId = 'txn_' . str_repeat('g', 26);

    Http::fake([
        'https://api.paddle.com/transactions/' . $transactionId => Http::response([
            'data' => [
                'id' => $transactionId,
                'origin' => 'subscription_payment_method_change',
                'status' => 'past_due',
                'collection_mode' => 'automatic',
                'customer_id' => 'ctm_formy_owner',
                'custom_data' => ['app' => 'formy', 'user_id' => (string) $user->id],
            ],
        ], 200),
    ]);

    $this->postJson(route('subscription.checkout-recovery-bootstrap'), [
        'transaction_id' => $transactionId,
    ])->assertOk()->assertJson([
        'type' => 'success',
        'transaction_id' => $transactionId,
        'flow' => 'payment_method_update',
        'plan_family' => null,
        'plan' => null,
    ]);
});

it('returns a generic recovery error when Paddle is unreachable', function () {
    $user = $this->createUser();
    $user->customer()->create([
        'paddle_id' => 'ctm_formy_owner',
        'name' => $user->name,
        'email' => $user->email,
    ]);
    $this->actingAsUser($user);
    $transactionId = 'txn_' . str_repeat('h', 26);

    Http::fake(fn () => throw new ConnectionException('Paddle timed out'));

    $this->postJson(route('subscription.checkout-recovery-bootstrap'), [
        'transaction_id' => $transactionId,
    ])->assertNotFound()->assertJson([
        'type' => 'error',
        'message' => 'This checkout link is invalid or is no longer available.',
    ]);
});

it('does not expose the removed trial-suffixed checkout route', function () {
    $this->actingAsUser();

    $this->getJson('/subscription/new/pro/monthly/checkout/with-trial')
        ->assertNotFound();
});

it('returns explicit error when upgrading yearly without an active subscription row', function () {
    $user = $this->createUser();
    config(['opnform.extra_pro_users_emails' => [$user->email]]);
    $workspace = $this->createUserWorkspace($user);
    $this->actingAsUser($user);

    $response = $this->postJson(route('subscription.upgrade-to-yearly'), [
        'workspace_id' => $workspace->id,
    ]);

    $response->assertStatus(400)->assertJson([
        'type' => 'error',
        'message' => 'No active subscription found for this user.',
    ]);
});

it('keeps the current subscription tier when switching to yearly billing', function (string $tier) {
    $monthlyPrice = "pri_test_{$tier}_monthly";
    $yearlyPrice = "pri_test_{$tier}_yearly";
    config([
        "pricing.test.$tier.pricing.monthly" => $monthlyPrice,
        "pricing.test.$tier.pricing.yearly" => $yearlyPrice,
    ]);
    $user = $this->createUserOnTier($tier);
    $subscription = $user->activeDefaultSubscription();
    $subscription->items()->firstOrFail()->update(['price_id' => $monthlyPrice]);
    $workspace = $this->createUserWorkspace($user);
    Http::fake(['*' => Http::response(['data' => []])]);
    $this->actingAsUser($user);

    $this->postJson(route('subscription.upgrade-to-yearly'), [
        'workspace_id' => $workspace->id,
    ])->assertSuccessful()
        ->assertJsonPath('message', trans('messages.subscription.upgraded_to_yearly'));

    Http::assertSent(fn ($request) => $request->method() === 'PATCH'
        && str_ends_with($request->url(), '/subscriptions/' . $subscription->paddle_id)
        && $request['items'] === [['price_id' => $yearlyPrice, 'quantity' => 1]]
        && $request['proration_billing_mode'] === 'prorated_immediately');
})->with(['lite', 'basic', 'pro']);

it('explains an unavailable yearly switch without claiming the active subscription is missing', function (
    string $tier,
    ?string $yearlyPrice
) {
    $monthlyPrice = "pri_test_{$tier}_monthly";
    config([
        "pricing.test.$tier.pricing.monthly" => $monthlyPrice,
        "pricing.test.$tier.pricing.yearly" => $yearlyPrice,
    ]);
    $user = $this->createUserOnTier($tier);
    $subscription = $user->activeDefaultSubscription();
    $subscription->items()->firstOrFail()->update(['price_id' => $monthlyPrice]);
    $workspace = $this->createUserWorkspace($user);
    Http::fake(['*' => Http::response(['data' => []])]);
    $this->actingAsUser($user);

    $this->postJson(route('subscription.upgrade-to-yearly'), [
        'workspace_id' => $workspace->id,
    ])->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.yearly_unavailable'));

    expect($subscription->fresh()->status)->toBe('active');
    Http::assertNotSent(fn ($request) => $request->method() === 'PATCH');
})->with([
    'Lite without a yearly price' => ['lite', null],
    'Basic without a yearly price' => ['basic', null],
    'Pro without a yearly price' => ['pro', null],
    'legacy plan without a self-serve yearly switch' => ['legacy_default', 'pri_legacy_yearly'],
]);

it('tells the customer a plan is unavailable instead of asking them to retry forever', function () {
    // Regression: a plan advertised on the pricing page but missing its Paddle
    // price id returned the "checkout already in progress" message, which told
    // the customer to retry a checkout that could never succeed.
    config(['pricing.test.lite.pricing.monthly' => null]);

    $user = $this->createUser();
    $this->actingAsUser($user);

    $this->postJson(route('subscription.checkout-bootstrap', [
        'subscription' => 'lite',
        'plan' => 'monthly',
    ]))->assertStatus(422)->assertJson([
        'type' => 'error',
        'message' => trans('messages.subscription.plan_unavailable'),
    ]);
});

it('recovers checkout when the resolved Paddle customer is held by a deleted billable', function () {
    // Regression: Cashier resolves an existing Paddle customer by email (the
    // Paddle account is shared across products) and then throws a plain
    // LogicException when that id is already stored locally. Checkout used to
    // 500 forever for the affected user.
    config([
        'cashier.client_side_token' => 'live_test_public_token',
        'pricing.test.lite.pricing.monthly' => 'pri_test_lite_monthly',
    ]);

    $orphanOwner = $this->createUser();
    $orphanOwner->customer()->create([
        'paddle_id' => 'ctm_shared_customer',
        'name' => $orphanOwner->name,
        'email' => $orphanOwner->email,
    ]);
    $orphanOwnerId = $orphanOwner->id;
    $orphanOwner->forceDelete();

    $user = $this->createUser();
    $this->actingAsUser($user);

    Http::fake([
        '*/customers*' => Http::response(['data' => [['id' => 'ctm_shared_customer', 'email' => $user->email, 'name' => $user->name]]]),
    ]);

    $this->postJson(route('subscription.checkout-bootstrap', [
        'subscription' => 'lite',
        'plan' => 'monthly',
    ]))->assertOk()->assertJson([
        'type' => 'success',
        'price_id' => 'pri_test_lite_monthly',
        'customer_id' => 'ctm_shared_customer',
    ]);

    expect(\Laravel\Paddle\Cashier::$customerModel::where('paddle_id', 'ctm_shared_customer')->first()->billable_id)
        ->not->toBe($orphanOwnerId);
});

it('returns an honest error when Paddle is unreachable during checkout', function () {
    config(['pricing.test.lite.pricing.monthly' => 'pri_test_lite_monthly']);

    $user = $this->createUser();
    $this->actingAsUser($user);

    Http::fake(fn () => throw new ConnectionException('Paddle unreachable'));

    $this->postJson(route('subscription.checkout-bootstrap', [
        'subscription' => 'lite',
        'plan' => 'monthly',
    ]))->assertStatus(502)->assertJson([
        'type' => 'error',
        'message' => trans('messages.subscription.checkout_unavailable'),
    ]);
});
