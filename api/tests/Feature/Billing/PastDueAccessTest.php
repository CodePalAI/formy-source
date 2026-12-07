<?php

use App\Models\Billing\Subscription;
use App\Notifications\Subscription\FailedPaymentNotification;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Billing\BillingSource;
use App\Service\Email\EmailContextBuilder;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| A failed renewal keeps the plan while Paddle retries it
|--------------------------------------------------------------------------
|
| Paddle moves a subscription to `past_due` on the first failed renewal and
| keeps retrying until dunning gives up, when it cancels. Its provisioning
| guide grants full access meanwhile, with a banner and a payment-method link.
| Formy used to drop the account to Free on the first failure, which broke a
| paying customer's forms during the window in which a failure is fixable.
|
*/

beforeEach(function () {
    Http::preventStrayRequests();
});

function pastDueAccessSubscription($user, string $status, string $family = 'lite', ?string $paddleId = null): Subscription
{
    config([
        "pricing.test.$family.product_id" => "prod_test_$family",
        "pricing.test.$family.pricing.monthly" => "pri_test_{$family}_monthly",
    ]);

    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => $paddleId ?? 'sub_' . Str::random(10),
        'status' => $status,
    ]);
    $subscription->items()->create([
        'product_id' => "prod_test_$family",
        'price_id' => "pri_test_{$family}_monthly",
        'status' => 'active',
        'quantity' => 1,
    ]);
    $user->flush();

    return $subscription;
}

it('keeps the paid tier and its workspace while the renewal is past due', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    pastDueAccessSubscription($user, 'past_due', 'basic');

    $user = $user->fresh();

    expect($user->is_subscribed)->toBeTrue()
        ->and(PlanPolicy::resolveUserTier($user))->toBe('basic')
        ->and($workspace->fresh()->is_pro)->toBeTrue()
        ->and(BillingSource::forUser($user))->toBe(BillingSource::PAID);
});

it('drops to Free once Paddle gives up and cancels', function () {
    $user = $this->createUser();
    pastDueAccessSubscription($user, 'canceled', 'basic');

    $user = $user->fresh();

    expect($user->is_subscribed)->toBeFalse()
        ->and(PlanPolicy::resolveUserTier($user))->toBe('free');
});

it('tells the app when the account has a renewal to fix', function (string $status, ?string $paddleId, bool $expected) {
    $user = $this->createUser();
    pastDueAccessSubscription($user, $status, 'lite', $paddleId);
    $this->actingAsUser($user);

    $this->getJson(route('user.current'))
        ->assertOk()
        ->assertJsonPath('has_past_due_subscription', $expected);
})->with([
    'past due' => ['past_due', null, true],
    'active' => ['active', null, false],
    'canceled' => ['canceled', null, false],
    // A staff grant is never billed, so it can never be past due.
    'manual grant' => ['past_due', AdminSubscriptionService::MANUAL_PREFIX . 'grant', false],
]);

it('refuses a plan change on a past due subscription instead of sending one Paddle rejects', function (string $route, array $body) {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    pastDueAccessSubscription($user, 'past_due', 'lite');
    config([
        'pricing.test.pro.product_id' => 'prod_test_pro',
        'pricing.test.pro.pricing.monthly' => 'pri_test_pro_monthly',
    ]);
    $this->actingAsUser($user);

    $this->postJson(route($route), ['workspace_id' => $workspace->id] + $body)
        ->assertStatus(400)
        ->assertJsonPath('message', trans('messages.subscription.past_due'));

    Http::assertNothingSent();
})->with([
    'change plan' => ['subscription.change-plan', ['plan' => 'pro', 'interval' => 'monthly']],
    'upgrade to yearly' => ['subscription.upgrade-to-yearly', []],
]);

it('links the failed-payment email straight to the payment-method page, in Hebrew', function () {
    $user = $this->createUser();
    $subscription = pastDueAccessSubscription($user, 'past_due');

    $notification = new FailedPaymentNotification($subscription->id, 'txn_test');
    // Laravel applies the notification's locale only when it is sent.
    app()->setLocale($notification->locale);
    $mail = $notification->toMail($user);

    expect($mail->actionUrl)->toBe(front_url('/redirect/billing-portal?intent=payment_method'))
        ->and($mail->actionText)->toBe('עדכון אמצעי תשלום')
        ->and(implode(' ', $mail->introLines))->toContain('המסלול שלכם ממשיך לפעול בינתיים')
        // Not only cards fail: the one recent failure was a revoked PayPal agreement.
        ->and($mail->greeting)->toContain('אמצעי התשלום');
});

it('gives the dunning emails the payment-method link and the plan name customers know', function () {
    $user = $this->createUser();
    $subscription = pastDueAccessSubscription($user, 'past_due', 'basic');

    $context = app(EmailContextBuilder::class)->forSubscription($subscription->fresh());

    expect($context['subscription']['update_url'])->toBe(front_url('/redirect/billing-portal?intent=payment_method'))
        ->and($context['subscription']['plan'])->toBe(config('plans.tiers.basic.name'));
});

it('re-syncs the seat line once a past due subscription is paid', function () {
    \Illuminate\Support\Facades\Queue::fake();
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $subscription = pastDueAccessSubscription($user, 'past_due');
    \Illuminate\Support\Facades\Queue::assertNotPushed(\App\Jobs\Billing\WorkspaceUsersUpdated::class);

    // Paddle rejects item changes while past due, so members added meanwhile
    // were never billed; the first moment it accepts them is recovery.
    $subscription->update(['status' => 'active']);

    \Illuminate\Support\Facades\Queue::assertPushed(
        \App\Jobs\Billing\WorkspaceUsersUpdated::class,
        fn ($job) => $job->workspace->is($workspace),
    );
});
