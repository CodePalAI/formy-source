<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

/*
 * Paddle retries any delivery it does not see a 2xx for, and re-sends an event
 * whenever we are slow or restart mid-request. Every handler in PaddleController
 * has an external side effect — a dunning email, an automation enrolment — so a
 * replayed event used to mean the customer heard about the same failed payment
 * twice. These tests pin the dedupe ledger that prevents it.
 */

function idempotencySignature(string $body, string $secret, int $timestamp): string
{
    return 'ts=' . $timestamp . ';h1=' . hash_hmac('sha256', "{$timestamp}:{$body}", $secret);
}

function postPaddleWebhook(array $payload): Illuminate\Testing\TestResponse
{
    $body = json_encode($payload);
    $signature = idempotencySignature($body, 'pdl_ntfset_testsecret', time());

    return test()->call(
        'POST',
        '/paddle/webhook',
        [],
        [],
        [],
        ['HTTP_PADDLE_SIGNATURE' => $signature, 'CONTENT_TYPE' => 'application/json'],
        $body
    );
}

beforeEach(function () {
    Config::set('cashier.webhook_secret', 'pdl_ntfset_testsecret');
});

it('records the event id the first time a webhook is delivered', function () {
    postPaddleWebhook([
        'event_id' => 'evt_first_delivery',
        'event_type' => 'api_key.expiring',
        'data' => [],
    ])->assertOk();

    $row = DB::table('paddle_webhook_events')->where('event_id', 'evt_first_delivery')->first();

    expect($row)->not->toBeNull()
        ->and($row->event_type)->toBe('api_key.expiring')
        ->and($row->processed_at)->not->toBeNull();
});

it('does not run handlers again when Paddle replays the same event', function () {
    Queue::fake();

    // A real journey, so the assertion is about the effect Paddle's replay
    // would have on a customer rather than about a job class.
    $automation = EmailAutomation::factory()->create([
        'trigger_event' => 'subscription.past_due',
        'reentry_policy' => EmailAutomation::REENTRY_ALWAYS,
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);

    $user = $this->createUser();
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::lower(Str::random(26)),
        'status' => 'past_due',
    ]);

    $payload = [
        'event_id' => 'evt_replayed_payment_failure',
        'event_type' => 'transaction.payment_failed',
        'data' => [
            'id' => 'txn_replayed',
            'customer_id' => 'ctm_replayed',
            'subscription_id' => $subscription->paddle_id,
            'currency_code' => 'ILS',
            'details' => ['totals' => ['grand_total' => '2900']],
        ],
    ];

    postPaddleWebhook($payload)->assertOk();
    expect(EmailAutomationRun::query()->count())->toBe(1);

    // Paddle retries the exact same event.
    postPaddleWebhook($payload)->assertOk();

    // Still one — the replay must not chase the customer a second time. Note
    // the automation re-enters *always*, so this is the webhook's idempotency
    // doing the work rather than the enrolment dedupe masking a second call.
    expect(EmailAutomationRun::query()->count())->toBe(1);
    expect(DB::table('paddle_webhook_events')->where('event_id', $payload['event_id'])->count())->toBe(1);
});

it('releases the claim when handling throws so Paddle can retry for real', function () {
    // `subscription.updated` with no data blows up inside Cashier's handler.
    // The event must not be recorded as handled, or the retry that would have
    // succeeded gets silently swallowed forever.
    $payload = [
        'event_id' => 'evt_handler_exploded',
        'event_type' => 'subscription.updated',
    ];

    try {
        postPaddleWebhook($payload);
    } catch (\Throwable) {
        // The failure itself is the precondition, not the assertion.
    }

    expect(DB::table('paddle_webhook_events')->where('event_id', 'evt_handler_exploded')->exists())
        ->toBeFalse();
});

it('falls back to notification_id when the payload carries no event id', function () {
    postPaddleWebhook([
        'notification_id' => 'ntf_only',
        'event_type' => 'api_key.expiring',
        'data' => [],
    ])->assertOk();

    expect(DB::table('paddle_webhook_events')->where('event_id', 'ntf_only')->exists())->toBeTrue();
});

it('still processes a payload that carries no identifier at all', function () {
    postPaddleWebhook([
        'event_type' => 'api_key.expiring',
        'data' => [],
    ])->assertOk();

    expect(DB::table('paddle_webhook_events')->count())->toBe(0);
});

it('keeps the first past_due_since when a second failure lands concurrently', function () {
    Queue::fake();

    $user = $this->createUser();
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::lower(Str::random(26)),
        // Created 'active': the model stamps past_due_since itself on a
        // status transition, and we want startDunning() to be the writer here
        // (the `subscription.updated` event often lands after this one).
        'status' => 'active',
    ]);

    expect($subscription->past_due_since)->toBeNull();

    $firstStamp = Carbon::parse('2026-01-01 10:00:00');
    Carbon::setTestNow($firstStamp);
    postPaddleWebhook([
        'event_id' => 'evt_failure_one',
        'event_type' => 'transaction.payment_failed',
        'data' => [
            'id' => 'txn_one',
            'customer_id' => 'ctm_x',
            'subscription_id' => $subscription->paddle_id,
        ],
    ])->assertOk();

    // A distinct event (Paddle's automatic retry failing again) an hour later.
    Carbon::setTestNow($firstStamp->copy()->addHour());
    postPaddleWebhook([
        'event_id' => 'evt_failure_two',
        'event_type' => 'transaction.payment_failed',
        'data' => [
            'id' => 'txn_two',
            'customer_id' => 'ctm_x',
            'subscription_id' => $subscription->paddle_id,
        ],
    ])->assertOk();

    $fresh = $subscription->fresh();

    // The clock stays on the *first* failure, or the day 3 / day 7 dunning
    // ladder restarts every time Paddle retries the card.
    expect(Carbon::parse($fresh->past_due_since)->timestamp)->toBe($firstStamp->timestamp)
        // The transaction id still tracks the latest failure: it is what the
        // payment-method-update link is built from.
        ->and($fresh->past_due_transaction_id)->toBe('txn_two');

    Carbon::setTestNow();
});

it('records one trusted completed original and one gross-capture conversion for duplicate signed deliveries', function () {
    Queue::fake();
    \Illuminate\Support\Facades\Http::preventStrayRequests();
    config([
        'audit.categories.billing' => true,
        'services.meta_conversions.pixel_id' => 'synthetic',
        'services.meta_conversions.access_token' => 'synthetic',
    ]);
    $user = $this->createUser(['email' => 'buyer@billing.test']);
    $customer = $user->customer()->create(['paddle_id' => 'ctm_'.str_repeat('a', 26)]);
    $payload = [
        'event_id' => 'evt_checkout_complete', 'event_type' => 'transaction.completed',
        'occurred_at' => now()->toIso8601String(),
        'data' => [
            'id' => 'txn_'.str_repeat('b', 26), 'customer_id' => $customer->paddle_id,
            'subscription_id' => null, 'invoice_number' => null, 'status' => 'completed',
            'currency_code' => 'ILS', 'billed_at' => now()->subMinute()->toIso8601String(), 'origin' => 'web',
            'details' => ['totals' => ['total' => '11800', 'tax' => '1800']],
            'custom_data' => ['app' => 'formy', 'marketing_consent' => 'granted', 'plan_family' => 'basic'],
            'payments' => [[
                'payment_attempt_id' => (string) Str::uuid(), 'status' => 'captured',
                'amount' => '10000', 'captured_at' => now()->subSeconds(30)->toIso8601String(),
            ]],
        ],
    ];
    postPaddleWebhook($payload)->assertOk();
    postPaddleWebhook($payload)->assertOk();
    $payload['event_id'] = 'evt_same_checkout_entity';
    postPaddleWebhook($payload)->assertOk();
    expect(\Laravel\Paddle\Transaction::query()->count())->toBe(1);
    $audit = \App\Models\AdminAuditLog::query()->where('action', 'transaction.completed')->sole();
    expect($audit->meta['billable_id'])->toBe($user->id)
        ->and($audit->meta['original_total'])->toBe('11800')
        ->and($audit->meta['captured_payment'])->toBe('unavailable')
        ->and($audit->summary)->not->toBe('Payment completed.');
    Queue::assertPushed(\App\Jobs\Marketing\SendMetaConversion::class, 1);
    Queue::assertPushed(\App\Jobs\Marketing\SendMetaConversion::class, fn ($job) => $job->event['custom_data']['value'] === 100.0);
    \Illuminate\Support\Facades\Http::assertNothingSent();
});

it('does not backfill capture from an ignored enriched duplicate of an initially fully credited transaction', function () {
    Queue::fake();
    config(['services.meta_conversions.pixel_id' => 'synthetic', 'services.meta_conversions.access_token' => 'synthetic']);
    $user = $this->createUser(['email' => 'credited@billing.test']);
    $customer = $user->customer()->create(['paddle_id' => 'ctm_'.str_repeat('c', 26)]);
    $payload = [
        'event_id' => 'evt_full_credit', 'event_type' => 'transaction.completed',
        'occurred_at' => now()->toIso8601String(),
        'data' => [
            'id' => 'txn_'.str_repeat('d', 26), 'customer_id' => $customer->paddle_id,
            'subscription_id' => null, 'invoice_number' => null, 'status' => 'completed',
            'currency_code' => 'ILS', 'billed_at' => now()->toIso8601String(), 'origin' => 'web',
            'details' => ['totals' => ['total' => '11800', 'tax' => '1800', 'credit' => '11800', 'grand_total' => '0']],
            'custom_data' => ['app' => 'formy', 'marketing_consent' => 'granted'],
            'payments' => [],
        ],
    ];
    postPaddleWebhook($payload)->assertOk();
    $payload['event_id'] = 'evt_later_enrichment';
    $payload['data']['payments'] = [[
        'payment_attempt_id' => (string) Str::uuid(), 'status' => 'captured',
        'amount' => '11800', 'captured_at' => now()->toIso8601String(),
    ]];
    postPaddleWebhook($payload)->assertOk();
    Queue::assertNotPushed(\App\Jobs\Marketing\SendMetaConversion::class);
    expect(\Laravel\Paddle\Transaction::query()->sole()->getRawOriginal('total'))->toBe('11800');
});

it('does not persist financial evidence or queue Purchase from an invalid signature', function () {
    Queue::fake();
    $body = json_encode(['event_id' => 'evt_untrusted', 'event_type' => 'transaction.completed', 'data' => []]);
    $this->call('POST', '/paddle/webhook', [], [], [], [
        'HTTP_PADDLE_SIGNATURE' => idempotencySignature($body, 'incorrect-test-secret', time()),
        'CONTENT_TYPE' => 'application/json',
    ], $body)->assertForbidden();
    expect(\Laravel\Paddle\Transaction::query()->count())->toBe(0)
        ->and(DB::table('paddle_webhook_events')->count())->toBe(0);
    Queue::assertNotPushed(\App\Jobs\Marketing\SendMetaConversion::class);
});
