<?php

use App\Service\Admin\AdminSubscriptionService;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| Billing portal / cancellation entry point
|--------------------------------------------------------------------------
|
| The Paddle-hosted customer portal is the *only* self-serve way a customer
| can cancel. Every guard that turns this endpoint into an error therefore
| removes a subscriber's ability to leave (or to fix a failing card), so each
| status is pinned individually here.
|
*/

function attachPaddleCustomer($user, string $paddleId = 'ctm_test_customer'): void
{
    $user->customer()->create([
        'paddle_id' => $paddleId,
        'name' => $user->name,
        'email' => $user->email,
    ]);
    $user->refresh();
}

function attachSubscription($user, string $status, string $type = 'default', ?string $paddleId = null)
{
    return $user->subscriptions()->create([
        'type' => $type,
        'paddle_id' => $paddleId ?? 'sub_' . Str::random(10),
        'status' => $status,
    ]);
}

/**
 * Cashier targets `sandbox-api.paddle.com` whenever `cashier.sandbox` is on —
 * which it is in `.env.example` — so a host-pinned stub silently misses and
 * Laravel lets the request out to the real Paddle API. Match either host and
 * make any unstubbed call fail loudly instead of going over the wire.
 */
beforeEach(function () {
    Http::preventStrayRequests();
});

function fakePortalSession(array $data): void
{
    Http::fake([
        '*api.paddle.com/customers/*/portal-sessions' => Http::response(['data' => $data], 200),
    ]);
}

function portalSessionPayload(string $overview = 'https://customer-portal.paddle.com/overview', array $subscriptions = []): array
{
    return [
        'id' => 'cpls_test',
        'customer_id' => 'ctm_test_customer',
        'urls' => [
            'general' => ['overview' => $overview],
            'subscriptions' => $subscriptions,
        ],
    ];
}

it('refuses the billing portal for a user who has never been a Paddle customer', function () {
    $user = $this->createUser();
    $this->actingAsUser($user);

    $this->getJson(route('subscription.billing-portal'))
        ->assertStatus(400)
        ->assertJsonPath('type', 'error')
        ->assertJsonPath('message', trans('messages.subscription.subscribe_first_for_billing'));
});

it('opens the billing portal for an active subscriber', function () {
    $user = $this->createUser();
    attachPaddleCustomer($user);
    $subscription = attachSubscription($user, 'active');
    $this->actingAsUser($user);

    fakePortalSession(portalSessionPayload());

    $this->getJson(route('subscription.billing-portal'))
        ->assertOk()
        ->assertJsonPath('portal_url', 'https://customer-portal.paddle.com/overview');

    Http::assertSent(fn ($request) => data_get($request->data(), 'subscription_ids.0') === $subscription->paddle_id);
});

/**
 * The regression this suite exists for: a subscriber in Paddle's dunning
 * retry window used to be told "please subscribe first", leaving them unable
 * to update their card *or* cancel while Paddle kept retrying the charge.
 */
it('opens the billing portal for a past_due subscriber so they can pay or cancel', function () {
    $user = $this->createUser();
    attachPaddleCustomer($user);
    $subscription = attachSubscription($user, 'past_due');
    $this->actingAsUser($user);

    fakePortalSession(portalSessionPayload());

    $this->getJson(route('subscription.billing-portal'))
        ->assertOk()
        ->assertJsonPath('portal_url', 'https://customer-portal.paddle.com/overview');

    Http::assertSent(fn ($request) => data_get($request->data(), 'subscription_ids.0') === $subscription->paddle_id);
});

/*
 * The payment-method page is the only thing that fixes a failed renewal, and
 * it also charges the overdue amount. Every failed-payment surface links here.
 */
it('opens a past_due subscriber straight on the payment-method page', function () {
    $user = $this->createUser();
    attachPaddleCustomer($user);
    attachSubscription($user, 'past_due', 'default', 'sub_past_due');
    $this->actingAsUser($user);

    fakePortalSession(portalSessionPayload(subscriptions: [
        ['id' => 'sub_someone_else', 'update_subscription_payment_method' => 'https://portal.test/wrong'],
        ['id' => 'sub_past_due', 'update_subscription_payment_method' => 'https://portal.test/update-payment'],
    ]));

    $this->getJson(route('subscription.billing-portal'))
        ->assertOk()
        ->assertJsonPath('portal_url', 'https://portal.test/update-payment');
});

it('opens the payment-method page for an active subscriber who asked for it', function () {
    $user = $this->createUser();
    attachPaddleCustomer($user);
    attachSubscription($user, 'active', 'default', 'sub_active');
    $this->actingAsUser($user);

    fakePortalSession(portalSessionPayload(subscriptions: [
        ['id' => 'sub_active', 'update_subscription_payment_method' => 'https://portal.test/update-payment'],
    ]));

    $this->getJson(route('subscription.billing-portal'))
        ->assertOk()
        ->assertJsonPath('portal_url', 'https://customer-portal.paddle.com/overview');

    $this->getJson(route('subscription.billing-portal', ['intent' => 'payment_method']))
        ->assertOk()
        ->assertJsonPath('portal_url', 'https://portal.test/update-payment');
});

it('opens the billing portal for a paused subscriber', function () {
    $user = $this->createUser();
    attachPaddleCustomer($user);
    attachSubscription($user, 'paused');
    $this->actingAsUser($user);

    fakePortalSession(portalSessionPayload());

    $this->getJson(route('subscription.billing-portal'))->assertOk();
});

it('opens the billing portal for an enterprise subscriber', function () {
    $user = $this->createUser();
    attachPaddleCustomer($user);
    $subscription = attachSubscription($user, 'active', 'enterprise');
    $this->actingAsUser($user);

    fakePortalSession(portalSessionPayload());

    $this->getJson(route('subscription.billing-portal'))
        ->assertOk()
        ->assertJsonPath('portal_url', 'https://customer-portal.paddle.com/overview');

    Http::assertSent(fn ($request) => data_get($request->data(), 'subscription_ids.0') === $subscription->paddle_id);
});

it('still opens the general portal for a customer whose only subscription is canceled', function () {
    $user = $this->createUser();
    attachPaddleCustomer($user);
    attachSubscription($user, 'canceled');
    $this->actingAsUser($user);

    fakePortalSession(portalSessionPayload());

    $this->getJson(route('subscription.billing-portal'))
        ->assertOk()
        ->assertJsonPath('portal_url', 'https://customer-portal.paddle.com/overview');

    // No deep link is requested for a subscription Paddle no longer manages.
    Http::assertSent(fn ($request) => data_get($request->data(), 'subscription_ids') === null);
});

it('prefers a healthy subscription over a past_due one when deep linking', function () {
    $user = $this->createUser();
    attachPaddleCustomer($user);
    // Created active-first so DB recency ordering would pick the past_due one:
    // only the status priority can produce the right answer here.
    attachSubscription($user, 'active', 'default', 'sub_active');
    attachSubscription($user, 'past_due', 'default', 'sub_past_due');
    $this->actingAsUser($user);

    fakePortalSession(portalSessionPayload());

    $this->getJson(route('subscription.billing-portal'))->assertOk();

    Http::assertSent(fn ($request) => data_get($request->data(), 'subscription_ids.0') === 'sub_active');
});

it('never deep links an admin-granted manual subscription', function () {
    $user = $this->createUser();
    attachPaddleCustomer($user);
    attachSubscription($user, 'active', 'default', AdminSubscriptionService::MANUAL_PREFIX . 'granted-uuid');
    $this->actingAsUser($user);

    fakePortalSession(portalSessionPayload());

    $this->getJson(route('subscription.billing-portal'))
        ->assertOk()
        ->assertJsonPath('portal_url', 'https://customer-portal.paddle.com/overview');

    // A `manual_*` paddle_id has no Paddle counterpart, so it must never be
    // sent — otherwise every portal open costs a rejected call plus a retry.
    Http::assertSentCount(1);
    Http::assertSent(fn ($request) => data_get($request->data(), 'subscription_ids') === null);
});

it('falls back to the deep link matching our subscription when no overview url is returned', function () {
    $user = $this->createUser();
    attachPaddleCustomer($user);
    attachSubscription($user, 'active', 'default', 'sub_ours');
    $this->actingAsUser($user);

    Http::fake([
        '*api.paddle.com/customers/*/portal-sessions' => Http::response([
            'data' => [
                'urls' => [
                    'general' => [],
                    'subscriptions' => [
                        ['id' => 'sub_someone_else', 'cancel_subscription' => 'https://portal.test/wrong'],
                        ['id' => 'sub_ours', 'cancel_subscription' => 'https://portal.test/right'],
                    ],
                ],
            ],
        ], 200),
    ]);

    $this->getJson(route('subscription.billing-portal'))
        ->assertOk()
        ->assertJsonPath('portal_url', 'https://portal.test/right');
});

it('retries without a deep link when Paddle rejects the subscription id', function () {
    $user = $this->createUser();
    attachPaddleCustomer($user);
    attachSubscription($user, 'past_due', 'default', 'sub_rejected');
    $this->actingAsUser($user);

    Http::fakeSequence()
        ->push(['error' => ['code' => 'invalid_field', 'detail' => 'subscription does not belong to customer']], 400)
        ->push(['data' => portalSessionPayload()], 200);

    $this->getJson(route('subscription.billing-portal'))
        ->assertOk()
        ->assertJsonPath('portal_url', 'https://customer-portal.paddle.com/overview');

    Http::assertSentCount(2);

    // The retry must drop the deep link, otherwise it repeats the rejection.
    $sent = Http::recorded();
    expect(data_get($sent[0][0]->data(), 'subscription_ids.0'))->toBe('sub_rejected');
    expect(data_get($sent[1][0]->data(), 'subscription_ids'))->toBeNull();
});

it('returns a friendly 502 when Paddle is unavailable', function () {
    $user = $this->createUser();
    attachPaddleCustomer($user);
    attachSubscription($user, 'active');
    $this->actingAsUser($user);

    Http::fake([
        '*api.paddle.com/*' => Http::response([
            'error' => ['code' => 'internal_error', 'detail' => 'Paddle is having a bad day'],
        ], 500),
    ]);

    $this->getJson(route('subscription.billing-portal'))
        ->assertStatus(502)
        ->assertJsonPath('type', 'error')
        ->assertJsonPath('message', trans('messages.subscription.billing_portal_unavailable'));
});

it('returns a friendly 502 when Paddle returns a session with no usable url', function () {
    $user = $this->createUser();
    attachPaddleCustomer($user);
    attachSubscription($user, 'active');
    $this->actingAsUser($user);

    fakePortalSession(['urls' => ['general' => [], 'subscriptions' => []]]);

    $this->getJson(route('subscription.billing-portal'))
        ->assertStatus(502)
        ->assertJsonPath('message', trans('messages.subscription.billing_portal_unavailable'));
});

it('requires authentication', function () {
    $this->getJson(route('subscription.billing-portal'))->assertStatus(401);
});
