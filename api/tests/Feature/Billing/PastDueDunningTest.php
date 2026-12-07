<?php

use App\Console\Commands\SendPastDueWebhooks;
use App\Http\Controllers\Webhook\PaddleController;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailTemplate;
use App\Notifications\Subscription\FailedPaymentNotification;
use App\Service\Email\EmailAutomationEngine;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

/**
 * The dunning ladder, now run in-process.
 *
 * The markers, the windows and the Paddle read-back are unchanged — those are
 * billing logic and were always ours. What changed is the sink: instead of
 * three Make.com webhook stages there are three automations filtered on a
 * `stage` payload, plus an exit event that stops the ladder the moment the
 * customer pays. That last part is new, and is the reason the migration was
 * worth doing: under Make.com a day-7 chase scheduled on day 0 went out even
 * if the money arrived on day 4.
 */
function createPastDueTestSubscription($user, string $status = 'past_due', array $attributes = [])
{
    return $user->subscriptions()->create(array_merge([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::lower(Str::random(26)),
        'status' => $status,
    ], $attributes));
}

/**
 * A `transaction.payment_failed` webhook body, as Paddle sends it.
 */
function pastDueFailedPaymentPayload(string $customerPaddleId, string $subscriptionPaddleId): array
{
    return ['data' => [
        'id' => 'txn_01kyme07397wydpm1f7cknwqmk',
        'customer_id' => $customerPaddleId,
        'subscription_id' => $subscriptionPaddleId,
        'currency_code' => 'ILS',
        'billed_at' => '2026-07-28T13:18:07.465431Z',
        'details' => ['totals' => ['grand_total' => '2900']],
        'payments' => [
            ['status' => 'error', 'error_code' => 'canceled', 'method_details' => ['type' => 'paypal']],
        ],
    ]];
}

/**
 * The four billing journeys, each a bare wait so enrolment is observable
 * without these tests also becoming tests of the mailer.
 */
function seedDunningJourneys(): void
{
    foreach (['payment_failed', 'day_3', 'day_7'] as $stage) {
        $automation = EmailAutomation::factory()->create([
            'key' => 'billing.test-'.$stage,
            'trigger_event' => 'subscription.past_due',
            'trigger_filters' => ['stage' => $stage],
            'exit_events' => ['subscription.payment_recovered'],
            'reentry_policy' => EmailAutomation::REENTRY_AFTER_COMPLETION,
        ]);
        EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    }

    $recovered = EmailAutomation::factory()->create([
        'key' => 'billing.test-recovered',
        'trigger_event' => 'subscription.payment_recovered',
        'reentry_policy' => EmailAutomation::REENTRY_ALWAYS,
    ]);
    EmailAutomationStep::factory()->for($recovered, 'automation')->wait(60)->create(['position' => 1]);
}

function dunningRuns(string $stage): \Illuminate\Support\Collection
{
    return EmailAutomationRun::query()
        ->whereHas('automation', fn ($q) => $q->where('key', 'billing.test-'.$stage))
        ->get();
}

beforeEach(function () {
    Mail::fake();
    config()->set('email.send_window.categories', []);
});

it('stamps past_due_since the first time a subscription goes past due', function () {
    $user = $this->createUser();
    $subscription = createPastDueTestSubscription($user, 'active');

    expect($subscription->past_due_since)->toBeNull();

    $subscription->update(['status' => 'past_due']);

    expect($subscription->fresh()->past_due_since)->not->toBeNull();
});

it('does not move past_due_since when a retry re-saves the same status', function () {
    $user = $this->createUser();
    $subscription = createPastDueTestSubscription($user, 'active');
    $subscription->update(['status' => 'past_due']);

    $stamped = $subscription->fresh()->past_due_since;

    $subscription->fresh()->update(['status' => 'past_due']);

    expect($subscription->fresh()->past_due_since)->toEqual($stamped);
});

it('clears every dunning marker when the subscription leaves past due', function () {
    $user = $this->createUser();
    $subscription = createPastDueTestSubscription($user, 'past_due', [
        'past_due_since' => Carbon::now()->subDays(4),
        'past_due_transaction_id' => 'txn_test',
        'past_due_day3_notified_at' => Carbon::now()->subDay(),
    ]);

    $subscription->update(['status' => 'canceled']);

    $fresh = $subscription->fresh();
    expect($fresh->past_due_since)->toBeNull();
    expect($fresh->past_due_transaction_id)->toBeNull();
    expect($fresh->past_due_day3_notified_at)->toBeNull();
});

it('opens the recovered journey when a past due subscription becomes active again', function () {
    Queue::fake();
    seedDunningJourneys();

    $user = $this->createUser();
    $subscription = createPastDueTestSubscription($user, 'past_due', [
        'past_due_since' => Carbon::now()->subDays(4),
    ]);

    $subscription->update(['status' => 'active']);

    $run = dunningRuns('recovered')->first();
    expect($run)->not->toBeNull();
    expect($run->user_id)->toBe($user->id);
    expect($run->context['past_due_since'] ?? null)->not->toBeNull();
});

it('opens nothing for an unrelated status change', function () {
    Queue::fake();
    seedDunningJourneys();

    $user = $this->createUser();
    $subscription = createPastDueTestSubscription($user, 'trialing');

    $subscription->update(['status' => 'active']);

    expect(EmailAutomationRun::query()->count())->toBe(0);
});

it('records the failed transaction and opens the immediate journey', function () {
    Queue::fake();
    seedDunningJourneys();

    $user = $this->createUser();
    $subscription = createPastDueTestSubscription($user, 'past_due');

    $payload = ['data' => [
        'id' => 'txn_01kyme07397wydpm1f7cknwqmk',
        'subscription_id' => $subscription->paddle_id,
        'currency_code' => 'ILS',
        'billed_at' => '2026-07-28T13:18:07.465431Z',
        'details' => ['totals' => ['grand_total' => '2900']],
        'payments' => [
            ['status' => 'error', 'error_code' => 'canceled', 'method_details' => ['type' => 'paypal']],
        ],
    ]];

    $method = new ReflectionMethod(PaddleController::class, 'startDunning');
    $method->setAccessible(true);
    $method->invoke(app(PaddleController::class), $payload);

    $fresh = $subscription->fresh();
    expect($fresh->past_due_transaction_id)->toBe('txn_01kyme07397wydpm1f7cknwqmk');
    expect($fresh->past_due_since)->not->toBeNull();

    // The decline reason exists only on this webhook, so it has to be carried
    // into the run's context now — nothing later can recover it.
    $run = dunningRuns('payment_failed')->first();
    expect($run)->not->toBeNull();
    expect($run->context['error_code'])->toBe('canceled');
    expect($run->context['method'])->toBe('paypal');
    expect($run->context['amount_minor'])->toBe('2900');

    // And only that stage: the day_3 and day_7 filters must not match.
    expect(dunningRuns('day_3'))->toBeEmpty();
    expect(dunningRuns('day_7'))->toBeEmpty();
});

it('ignores a failed transaction that is not attached to a subscription', function () {
    Queue::fake();
    seedDunningJourneys();

    $method = new ReflectionMethod(PaddleController::class, 'startDunning');
    $method->setAccessible(true);
    $method->invoke(app(PaddleController::class), ['data' => ['id' => 'txn_one_off']]);

    expect(EmailAutomationRun::query()->count())->toBe(0);
});

it('opens the day_3 journey once for a subscription that is still past due', function () {
    Queue::fake();
    seedDunningJourneys();
    config(['cashier.api_key' => 'paddle-test-key']);
    Http::fake(['api.paddle.com/transactions/*' => Http::response([
        'data' => [
            'id' => 'txn_test',
            'currency_code' => 'ILS',
            'billed_at' => '2026-07-28T13:18:08.123Z',
            'details' => ['totals' => ['grand_total' => '2900']],
            'payments' => [[
                'status' => 'error',
                'error_code' => 'canceled',
                'method_details' => ['type' => 'paypal'],
            ]],
        ],
    ], 200)]);

    $user = $this->createUser();
    $subscription = createPastDueTestSubscription($user, 'past_due', [
        'past_due_since' => Carbon::now()->subDays(3),
        'past_due_transaction_id' => 'txn_test',
    ]);

    $this->artisan(SendPastDueWebhooks::class)->assertSuccessful();

    $run = dunningRuns('day_3')->first();
    expect($run)->not->toBeNull();
    // Follow-ups quote the same amount and decline reason as the first message,
    // read back from Paddle.
    expect($run->context['amount_minor'])->toBe('2900');
    expect($run->context['currency'])->toBe('ILS');
    expect($run->context['error_code'])->toBe('canceled');
    expect($run->context['method'])->toBe('paypal');

    expect($subscription->fresh()->past_due_day3_notified_at)->not->toBeNull();

    // A second sweep must not chase the same customer twice.
    $this->artisan(SendPastDueWebhooks::class)->assertSuccessful();
    expect(dunningRuns('day_3'))->toHaveCount(1);
});

it('back-fills the transaction id for a subscription that went past due before the feature shipped', function () {
    Queue::fake();
    seedDunningJourneys();
    config(['cashier.api_key' => 'paddle-test-key']);
    Http::fake(['api.paddle.com/transactions?*' => Http::response([
        'data' => [[
            'id' => 'txn_recovered_from_api',
            'currency_code' => 'ILS',
            'details' => ['totals' => ['grand_total' => '2900']],
            'payments' => [],
        ]],
    ], 200)]);

    $user = $this->createUser();
    $subscription = createPastDueTestSubscription($user, 'past_due', [
        'past_due_since' => Carbon::now()->subDays(3),
        'past_due_transaction_id' => null,
    ]);

    $this->artisan(SendPastDueWebhooks::class)->assertSuccessful();

    expect($subscription->fresh()->past_due_transaction_id)->toBe('txn_recovered_from_api');
    expect(dunningRuns('day_3')->first()->context['transaction_id'])->toBe('txn_recovered_from_api');
});

it('still opens the journey when Paddle cannot be reached', function () {
    Queue::fake();
    seedDunningJourneys();
    config(['cashier.api_key' => 'paddle-test-key']);
    Http::fake(['api.paddle.com/*' => fn () => throw new \RuntimeException('paddle down')]);

    $user = $this->createUser();
    createPastDueTestSubscription($user, 'past_due', [
        'past_due_since' => Carbon::now()->subDays(3),
        'past_due_transaction_id' => 'txn_test',
    ]);

    $this->artisan(SendPastDueWebhooks::class)->assertSuccessful();

    // A nudge missing the amount is worth far more than a nudge that never
    // goes out, so the run opens with only the stage in its context.
    $run = dunningRuns('day_3')->first();
    expect($run)->not->toBeNull();
    expect($run->context['amount_minor'] ?? null)->toBeNull();
});

it('opens the day_7 journey for an older past due subscription', function () {
    Queue::fake();
    seedDunningJourneys();

    $user = $this->createUser();
    createPastDueTestSubscription($user, 'past_due', [
        'past_due_since' => Carbon::now()->subDays(9),
        'past_due_transaction_id' => 'txn_test',
        'past_due_day3_notified_at' => Carbon::now()->subDays(6),
    ]);

    $this->artisan(SendPastDueWebhooks::class)->assertSuccessful();

    expect(dunningRuns('day_7'))->toHaveCount(1);
    expect(dunningRuns('day_3'))->toBeEmpty();
});

it('leaves a freshly past due subscription alone', function () {
    Queue::fake();
    seedDunningJourneys();

    $user = $this->createUser();
    createPastDueTestSubscription($user, 'past_due', [
        'past_due_since' => Carbon::now()->subHours(6),
    ]);

    $this->artisan(SendPastDueWebhooks::class)->assertSuccessful();

    expect(EmailAutomationRun::query()->count())->toBe(0);
});

it('cancels a scheduled chase when the customer pays', function () {
    Queue::fake();
    seedDunningJourneys();

    $user = $this->createUser();
    $subscription = createPastDueTestSubscription($user, 'past_due', [
        'past_due_since' => Carbon::now()->subDays(9),
        'past_due_day3_notified_at' => Carbon::now()->subDays(6),
    ]);

    $this->artisan(SendPastDueWebhooks::class)->assertSuccessful();
    expect(dunningRuns('day_7')->first()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE);

    // The money arrives while the day-7 chase is still waiting.
    $subscription->update(['status' => 'active']);

    expect(dunningRuns('day_7')->first()->status)->toBe(EmailAutomationRun::STATUS_EXITED);

    $this->travel(2)->hours();
    app(EmailAutomationEngine::class)->tick();

    Mail::assertNothingSent();
});

it('hands the message to no one but Paddle', function () {
    Queue::fake();
    Http::fake();
    seedDunningJourneys();

    $user = $this->createUser();
    createPastDueTestSubscription($user, 'past_due', [
        'past_due_since' => Carbon::now()->subDays(9),
        'past_due_day3_notified_at' => Carbon::now()->subDays(6),
    ]);

    $this->artisan(SendPastDueWebhooks::class)->assertSuccessful();

    // Reading the declined transaction back is billing, and stays. What must
    // never happen again is the customer's name and email leaving the building
    // so that somebody else can compose the email.
    Http::assertNotSent(fn ($request) => ! str_contains($request->url(), 'paddle.com'));
});

it('suppresses the built-in failed-payment email when a dunning journey is active', function () {
    Queue::fake();
    Notification::fake();

    $template = EmailTemplate::factory()->create([
        'key' => 'transactional.past-due-test',
        'category' => 'transactional',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);
    $automation = EmailAutomation::factory()->create([
        'key' => 'billing.test-payment_failed',
        'trigger_event' => 'subscription.past_due',
        'trigger_filters' => ['stage' => 'payment_failed'],
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')
        ->send($template->key)
        ->create(['position' => 1]);

    $user = $this->createUser();
    $user->customer()->create([
        'paddle_id' => 'ctm_test_customer',
        'name' => $user->name,
        'email' => $user->email,
    ]);
    $subscription = createPastDueTestSubscription($user, 'past_due');

    $method = new ReflectionMethod(PaddleController::class, 'handleTransactionPaymentFailed');
    $method->setAccessible(true);
    $method->invoke(
        app(PaddleController::class),
        pastDueFailedPaymentPayload('ctm_test_customer', $subscription->paddle_id)
    );

    // The automation's email carries the recovery link, so sending ours too
    // would be a second, weaker message about the same event.
    Notification::assertNothingSent();
    expect(dunningRuns('payment_failed'))->toHaveCount(1);
});

it('still sends the built-in failed-payment email while the journey is only in shadow', function () {
    Queue::fake();
    Notification::fake();

    // Shadow deliberately does not count as covered: it records what it would
    // have sent and sends nothing, so treating it as covered would leave the
    // customer with no notice at all.
    $automation = EmailAutomation::factory()->shadow()->create([
        'key' => 'billing.test-payment_failed',
        'trigger_event' => 'subscription.past_due',
        'trigger_filters' => ['stage' => 'payment_failed'],
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);

    $user = $this->createUser();
    $user->customer()->create([
        'paddle_id' => 'ctm_test_customer',
        'name' => $user->name,
        'email' => $user->email,
    ]);
    $subscription = createPastDueTestSubscription($user, 'past_due');

    $method = new ReflectionMethod(PaddleController::class, 'handleTransactionPaymentFailed');
    $method->setAccessible(true);
    $method->invoke(
        app(PaddleController::class),
        pastDueFailedPaymentPayload('ctm_test_customer', $subscription->paddle_id)
    );

    Notification::assertSentTo($user, FailedPaymentNotification::class);
    // The shadow run still opens — that is how the journey is proven against
    // production traffic before it is trusted with an inbox.
    expect(dunningRuns('payment_failed'))->toHaveCount(1);
});

it('sends the built-in failed-payment email when nothing is listening at all', function () {
    Queue::fake();
    Notification::fake();

    $user = $this->createUser();
    $user->customer()->create([
        'paddle_id' => 'ctm_test_customer',
        'name' => $user->name,
        'email' => $user->email,
    ]);
    $subscription = createPastDueTestSubscription($user, 'past_due');

    $method = new ReflectionMethod(PaddleController::class, 'handleTransactionPaymentFailed');
    $method->setAccessible(true);
    $method->invoke(
        app(PaddleController::class),
        pastDueFailedPaymentPayload('ctm_test_customer', $subscription->paddle_id)
    );

    // Nothing else would tell the customer their renewal failed.
    Notification::assertSentTo($user, FailedPaymentNotification::class);
});
