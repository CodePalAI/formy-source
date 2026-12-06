<?php

use App\Mail\AbandonedCheckoutAlertMail;
use App\Mail\SalesDigestMail;
use App\Models\AbandonedCheckoutAlert;
use App\Models\AdminAuditLog;
use App\Models\User;
use App\Service\Audit\CheckoutEvidencePolicy;
use App\Service\Sales\AbandonedCheckouts;
use App\Service\Sales\SalesDigest;
use App\Service\Observability\SchedulerWatchdog;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

/*
 * The founder hears about an unfinished checkout about an hour after it, from
 * the same first-party checkout evidence the morning digest reads. Internal
 * only: the customer is never emailed, the alert just drafts a note.
 */

function abandonedCheckoutTxn(): string
{
    return 'txn_'.strtolower(Str::random(26));
}

/** A checkout-evidence row exactly as the audit endpoint stores it. */
function abandonedCheckoutEvent(User $user, string $action, string $attemptId, array $properties = [], ?Carbon $at = null, array $attributes = []): AdminAuditLog
{
    $at ??= now();

    return AdminAuditLog::forceCreate(array_merge([
        'category' => AdminAuditLog::categoryFor($action),
        'action' => $action,
        'actor_id' => $user->id,
        'actor_type' => 'user',
        'status' => $action === 'checkout.failed' ? AdminAuditLog::STATUS_FAILURE : AdminAuditLog::STATUS_SUCCESS,
        'meta' => [
            'path' => '/redirect/checkout',
            'properties' => array_merge([
                'checkout_contract' => CheckoutEvidencePolicy::CONTRACT,
                'attempt_id' => $attemptId,
                'provider' => 'paddle',
                'flow' => 'new_subscription',
                'plan_family' => 'basic',
                'billing_interval' => 'monthly',
                'source_surface' => 'pricing_page',
                'gate' => 'pricing_page_cta',
            ], $properties),
            'reported_by' => 'client',
        ],
        'created_at' => $at,
        'updated_at' => $at,
    ], $attributes));
}

/** Open checkout `$minutesAgo` minutes ago (the form loads) and leave. Returns the attempt id. */
function abandonedCheckout(User $user, array $properties = [], int $minutesAgo = 70): string
{
    $attemptId = (string) Str::uuid();
    abandonedCheckoutEvent($user, 'checkout.open_requested', $attemptId, $properties, now()->subMinutes($minutesAgo + 1));
    abandonedCheckoutEvent($user, 'checkout.opened', $attemptId, $properties + ['transaction_id' => abandonedCheckoutTxn()], now()->subMinutes($minutesAgo));

    return $attemptId;
}

function abandonedCheckoutOutcome(string $attemptId): ?string
{
    return AbandonedCheckoutAlert::query()->where('attempt_id', $attemptId)->value('outcome');
}

function abandonedAlertSchedule(bool $enabled): array
{
    config(['formy.sales.abandoned_checkout_alert.enabled' => $enabled]);

    $schedule = new Schedule();
    $kernel = app(Kernel::class);
    Closure::bind(fn (Schedule $schedule) => $this->schedule($schedule), $kernel, $kernel::class)($schedule);
    $watchdog = app(SchedulerWatchdog::class);

    return collect($schedule->events())
        ->filter(fn ($event) => $watchdog->commandName($event) === 'formy:abandoned-checkout-alerts')
        ->values()
        ->all();
}

/** The note a rendered alert's button would open, decoded from its `mailto:`. */
function abandonedCheckoutDraft(string $html): array
{
    preg_match('/href="(mailto:[^"]+)"/', $html, $match);
    $mailto = html_entity_decode($match[1] ?? '', ENT_QUOTES);
    parse_str((string) parse_url($mailto, PHP_URL_QUERY), $query);

    return ['to' => (string) parse_url($mailto, PHP_URL_PATH), 'subject' => $query['subject'] ?? null, 'body' => $query['body'] ?? null];
}

beforeEach(function () {
    Mail::fake();
    config([
        'formy.sales.recipient' => 'sales@formy.test',
        'formy.sales.abandoned_checkout_alert.enabled' => true,
        'formy.sales.abandoned_checkout_alert.delay_minutes' => 60,
        'cashier.sandbox' => false,
    ]);
});

it('emails the sales mailbox about a checkout left unfinished an hour ago', function () {
    $user = $this->createUser(['name' => 'Dana Levi', 'email' => 'dana@clinic.test']);
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'title' => 'הצהרת בריאות',
        'visibility' => 'public',
        'properties' => [['id' => 'sig', 'name' => 'חתימה', 'type' => 'signature']],
    ]);
    $txn = abandonedCheckoutTxn();
    $attempt = abandonedCheckout($user, ['billing_interval' => 'yearly', 'transaction_id' => $txn]);

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertSent(AbandonedCheckoutAlertMail::class, 1);
    Mail::assertSent(AbandonedCheckoutAlertMail::class, function (AbandonedCheckoutAlertMail $mail) use ($user, $txn) {
        $alert = $mail->alert;
        $html = $mail->render();

        return $mail->hasTo('sales@formy.test')
            && $alert['user']['id'] === $user->id
            && $alert['attempts'][0]['plan_family'] === 'basic'
            && $alert['attempts'][0]['billing_interval'] === 'yearly'
            && $alert['attempts'][0]['furthest'] === 'checkout.opened'
            && $alert['attempts'][0]['transaction_id'] === $txn
            && $alert['forms'] === ['count' => 1, 'published' => 1, 'signature' => true, 'titles' => ['הצהרת בריאות']]
            && str_contains($mail->subject, 'תשלום שלא הושלם')
            && str_contains($mail->subject, 'Dana Levi')
            && str_contains($mail->subject, 'dana@clinic.test')
            && str_contains($mail->subject, 'Basic, חיוב שנתי')
            && str_contains($html, 'https://vendors.paddle.com/transactions-v2/'.$txn)
            && str_contains($html, '/admin/lookup?user_id='.$user->id)
            && str_contains($html, 'דרך: דף המחירים')
            && str_contains($html, 'הצהרת בריאות')
            && str_contains($html, 'mailto:dana@clinic.test?subject=');
    });
    expect(AbandonedCheckoutAlert::query()->where('attempt_id', $attempt)->first())
        ->outcome->toBe(AbandonedCheckoutAlert::OUTCOME_ALERTED)
        ->transaction_id->toBe($txn)
        ->alerted_at->not->toBeNull();
});

it('waits for an hour of quiet after the last checkout activity', function () {
    $this->travelTo(Carbon::parse('2026-10-11 09:00:00'));
    $user = $this->createUser();
    abandonedCheckout($user, minutesAgo: 0);

    // Back on the pricing page 40 minutes later: still deciding.
    $this->travelTo(Carbon::parse('2026-10-11 09:40:00'));
    abandonedCheckoutEvent($user, 'pricing.viewed', (string) Str::uuid());

    $this->travelTo(Carbon::parse('2026-10-11 10:30:00'));
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();
    Mail::assertNothingSent();

    $this->travelTo(Carbon::parse('2026-10-11 10:41:00'));
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();
    Mail::assertSent(AbandonedCheckoutAlertMail::class, 1);
});

it('honours the configured delay', function () {
    config(['formy.sales.abandoned_checkout_alert.delay_minutes' => 120]);
    abandonedCheckout($this->createUser(), minutesAgo: 90);

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();
    Mail::assertNothingSent();

    $this->travel(31)->minutes();
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();
    Mail::assertSent(AbandonedCheckoutAlertMail::class, 1);
});

it('reports an attempt once, however often it runs', function () {
    abandonedCheckout($this->createUser());

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();
    $this->travel(10)->minutes();
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertSent(AbandonedCheckoutAlertMail::class, 1);
    expect(AbandonedCheckoutAlert::count())->toBe(1);
});

it('folds a burst of attempts into one alert led by the latest', function () {
    $user = $this->createUser();
    abandonedCheckout($user, ['plan_family' => 'lite'], minutesAgo: 90);
    abandonedCheckout($user, ['plan_family' => 'pro', 'billing_interval' => 'yearly'], minutesAgo: 75);

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertSent(AbandonedCheckoutAlertMail::class, 1);
    Mail::assertSent(AbandonedCheckoutAlertMail::class, function (AbandonedCheckoutAlertMail $mail) {
        return count($mail->alert['attempts']) === 2
            && $mail->alert['attempt_count'] === 2
            && AbandonedCheckoutAlertMail::headlineAttempt($mail->alert)['plan_family'] === 'pro'
            && str_contains(AbandonedCheckoutAlertMail::note($mail->alert)['body'], 'למסלול Pro');
    });
    expect(AbandonedCheckoutAlert::where('outcome', AbandonedCheckoutAlert::OUTCOME_ALERTED)->count())->toBe(2);
});

it('alerts about an account at most once a day, and never late about a held-back attempt', function () {
    $user = $this->createUser();
    abandonedCheckout($user);
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    // Back three hours later, and gone again.
    $this->travel(3)->hours();
    $second = abandonedCheckout($user);
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertSent(AbandonedCheckoutAlertMail::class, 1);
    expect(abandonedCheckoutOutcome($second))->toBe(AbandonedCheckoutAlert::OUTCOME_THROTTLED);

    // The next day's attempt is reported, the held-back one is not.
    $this->travel(22)->hours();
    $third = abandonedCheckout($user);
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertSent(AbandonedCheckoutAlertMail::class, 2);
    Mail::assertSent(AbandonedCheckoutAlertMail::class, fn (AbandonedCheckoutAlertMail $mail) => array_column($mail->alert['attempts'], 'attempt_id') === [$third]);
    expect(abandonedCheckoutOutcome($second))->toBe(AbandonedCheckoutAlert::OUTCOME_THROTTLED);
});

it('reports a Paddle transaction once, however many times it is reopened', function () {
    $user = $this->createUser();
    $txn = abandonedCheckoutTxn();
    abandonedCheckout($user, ['transaction_id' => $txn]);
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    // Two days later, back through Paddle's recovery link to the same transaction.
    $this->travel(2)->days();
    $reopened = abandonedCheckout($user, [
        'transaction_id' => $txn,
        'flow' => 'new_subscription_recovery',
        'source_surface' => 'checkout_recovery',
        'gate' => 'paddle_recovery_email',
    ]);
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertSent(AbandonedCheckoutAlertMail::class, 1);
    expect(abandonedCheckoutOutcome($reopened))->toBe(AbandonedCheckoutAlert::OUTCOME_DUPLICATE);
});

it('stays quiet when they bought in the meantime', function (string $purchase) {
    $user = $this->createUser();
    $txn = abandonedCheckoutTxn();
    $attempt = abandonedCheckout($user, ['transaction_id' => $txn]);

    match ($purchase) {
        'active subscription' => $this->createUserOnTier('basic', $user),
        'subscription already cancelled' => $user->subscriptions()->create(['type' => 'default', 'paddle_id' => 'sub_'.Str::random(20), 'status' => 'canceled']),
        'completed transaction' => $user->transactions()->create([
            'paddle_id' => $txn, 'status' => 'completed', 'total' => '11800', 'tax' => '1800', 'currency' => 'ILS', 'billed_at' => now(),
        ]),
        'browser reported completion' => abandonedCheckoutEvent($user, 'checkout.completion_reported', (string) Str::uuid(), [], now()->subMinutes(65)),
        'success page viewed' => abandonedCheckoutEvent($user, 'checkout.return_viewed', (string) Str::uuid(), ['return_status' => 'success'], now()->subMinutes(65)),
    };

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertNothingSent();
    expect(abandonedCheckoutOutcome($attempt))->toBe(AbandonedCheckoutAlert::OUTCOME_PAID);
})->with([
    'active subscription',
    'subscription already cancelled',
    'completed transaction',
    'browser reported completion',
    'success page viewed',
]);

it('still reports someone on a staff gift or the free trial', function () {
    $user = $this->createUser();
    $user->subscriptions()->create(['type' => 'default', 'paddle_id' => 'manual_'.Str::random(10), 'status' => 'active']);
    abandonedCheckout($user);

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertSent(AbandonedCheckoutAlertMail::class, 1);
});

it('reports a failed payment with its reason, even when the payment form never loaded', function () {
    $user = $this->createUser();
    $attemptId = (string) Str::uuid();
    abandonedCheckoutEvent($user, 'checkout.open_requested', $attemptId, [], now()->subMinutes(81));
    abandonedCheckoutEvent($user, 'checkout.failed', $attemptId, ['stage' => 'sdk', 'reason' => 'load_failed'], now()->subMinutes(80));

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertSent(AbandonedCheckoutAlertMail::class, function (AbandonedCheckoutAlertMail $mail) {
        $html = $mail->render();

        return $mail->alert['attempts'][0]['failure'] === ['stage' => 'sdk', 'reason' => 'load_failed']
            && str_contains($mail->subject, 'ניסיון תשלום שנכשל')
            && str_contains($html, 'רכיב התשלום של Paddle לא נטען')
            && str_contains(abandonedCheckoutDraft($html)['body'], 'שדף התשלום לא נטען כמו שצריך');
    });
});

it('words the draft for a declined payment', function () {
    $user = $this->createUser();
    $attemptId = abandonedCheckout($user, minutesAgo: 75);
    abandonedCheckoutEvent($user, 'checkout.failed', $attemptId, ['stage' => 'payment', 'reason' => 'payment_failed'], now()->subMinutes(70));

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertSent(AbandonedCheckoutAlertMail::class, function (AbandonedCheckoutAlertMail $mail) {
        $draft = abandonedCheckoutDraft($mail->render());

        return str_contains($draft['body'], 'ושהתשלום לא עבר')
            && str_contains($mail->render(), 'התשלום לא עבר');
    });
});

it('ignores a checkout link without a plan and a page left before the form loaded', function () {
    $user = $this->createUser();
    $noPlan = (string) Str::uuid();
    abandonedCheckoutEvent($user, 'checkout.open_requested', $noPlan, ['plan_family' => null], now()->subMinutes(81));
    abandonedCheckoutEvent($user, 'checkout.failed', $noPlan, ['plan_family' => null, 'stage' => 'bootstrap', 'reason' => 'invalid_plan'], now()->subMinutes(80));
    abandonedCheckoutEvent($user, 'checkout.open_requested', (string) Str::uuid(), [], now()->subMinutes(75));

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertNothingSent();
    expect(AbandonedCheckoutAlert::count())->toBe(0);
});

it('leaves staff, the team\'s own domains, blocked and paying accounts, impersonation and card updates out', function () {
    config(['opnform.admin_emails' => ['owner@formy-staff.test']]);
    $admin = $this->createUser(['email' => 'owner@formy-staff.test']);
    $internal = $this->createUser(['email' => 'qa@formy.co.il']);
    $blocked = $this->createUser(['blocked_at' => now()]);
    $payer = $this->createUserOnTier('lite');
    foreach ([$admin, $internal, $blocked, $payer] as $user) {
        abandonedCheckout($user);
    }
    abandonedCheckout($this->createUser(), ['flow' => 'payment_method_update']);
    $impersonated = $this->createUser();
    abandonedCheckoutEvent($impersonated, 'checkout.opened', (string) Str::uuid(), [], now()->subMinutes(70), ['impersonator_id' => $admin->id]);

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertNothingSent();
});

it('falls back to ADMIN_EMAILS, and waits for a mailbox when there is none', function () {
    config(['formy.sales.recipient' => null, 'opnform.admin_emails' => []]);
    $attempt = abandonedCheckout($this->createUser());

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();
    Mail::assertNothingSent();
    expect(abandonedCheckoutOutcome($attempt))->toBeNull();

    config(['opnform.admin_emails' => ['founder@formy.test']]);
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertSent(AbandonedCheckoutAlertMail::class, fn (AbandonedCheckoutAlertMail $mail) => $mail->hasTo('founder@formy.test'));
});

it('does nothing while switched off, and is only scheduled while on', function () {
    config(['formy.sales.abandoned_checkout_alert.enabled' => false]);
    abandonedCheckout($this->createUser());

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();
    Mail::assertNothingSent();
    expect(AbandonedCheckoutAlert::count())->toBe(0)
        ->and(abandonedAlertSchedule(false))->toBe([]);

    $events = abandonedAlertSchedule(true);
    $after = new ReflectionProperty($events[0], 'afterCallbacks');

    expect($events)->toHaveCount(1)
        ->and($events[0]->expression)->toBe('*/5 * * * *')
        ->and($events[0]->withoutOverlapping)->toBeTrue()
        ->and(count($after->getValue($events[0]) ?? []))->toBeGreaterThanOrEqual(2);
});

it('previews without recording or sending anything', function () {
    $user = $this->createUser();
    abandonedCheckout($user, minutesAgo: 90);
    abandonedCheckout($user);

    $this->artisan('formy:abandoned-checkout-alerts --dry-run')
        ->expectsOutputToContain('would alert about user '.$user->id.': {"alerted":2}')
        ->expectsOutputToContain('abandoned checkout alerts (dry run): {"alerted":2,"paid":0')
        ->assertSuccessful();

    Mail::assertNothingSent();
    expect(AbandonedCheckoutAlert::count())->toBe(0);
});

it('records a failed send instead of retrying it every five minutes', function () {
    $attempt = abandonedCheckout($this->createUser());
    Mail::shouldReceive('to')->once()->andThrow(new RuntimeException('SES is down'));

    $this->artisan('formy:abandoned-checkout-alerts')->assertFailed();
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    expect(AbandonedCheckoutAlert::query()->where('attempt_id', $attempt)->first())
        ->outcome->toBe(AbandonedCheckoutAlert::OUTCOME_FAILED)
        ->alerted_at->toBeNull();
});

it('drafts the note without a name, since account names are often organisations', function () {
    $user = $this->createUser(['name' => 'התנועה לחופש בחירה בלידה', 'email' => 'office@birth-choice.test']);
    abandonedCheckout($user);

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertSent(AbandonedCheckoutAlertMail::class, function (AbandonedCheckoutAlertMail $mail) {
        $html = $mail->render();
        $draft = abandonedCheckoutDraft($html);
        $note = AbandonedCheckoutAlertMail::note($mail->alert);

        return $draft['to'] === 'office@birth-choice.test'
            && $draft['subject'] === $note['subject']
            && $draft['body'] === str_replace("\n", "\r\n", $note['body'])
            && str_starts_with($note['body'], "היי,\n\n")
            && ! str_contains($draft['subject'].$draft['body'], 'התנועה')
            && ! str_contains($html, 'היי התנועה')
            && str_contains($html, 'כתיבת מייל ללקוח')
            // The full name and address stay in the alert itself.
            && str_contains($html, 'התנועה לחופש בחירה בלידה')
            && str_contains($mail->subject, 'התנועה לחופש בחירה בלידה')
            && str_contains($mail->subject, 'office@birth-choice.test');
    });
});

it('does not let an account name plant links in the alert', function () {
    $this->createUser(['name' => '[פרטים](https://evil.example/admin) ![x](https://evil.example/p.gif)']);
    abandonedCheckout(User::query()->latest('id')->first());

    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertSent(AbandonedCheckoutAlertMail::class, function (AbandonedCheckoutAlertMail $mail) {
        $html = $mail->render();

        return ! str_contains($html, 'href="https://evil.example')
            && ! str_contains($html, 'src="https://evil.example')
            && ! str_contains($mail->subject, "\n");
    });
});

it('links the Paddle Billing dashboard, sandbox included', function () {
    expect(AbandonedCheckouts::paddleUrl('transactions-v2', 'txn_01k7abc'))->toBe('https://vendors.paddle.com/transactions-v2/txn_01k7abc');

    config(['cashier.sandbox' => true]);
    expect(AbandonedCheckouts::paddleUrl('customers-v2', 'ctm_01k7abc'))->toBe('https://sandbox-vendors.paddle.com/customers-v2/ctm_01k7abc');

    $user = $this->createUser();
    $user->customer()->create(['paddle_id' => 'ctm_01k7customer']);
    abandonedCheckout($user);
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    Mail::assertSent(AbandonedCheckoutAlertMail::class, fn (AbandonedCheckoutAlertMail $mail) => $mail->alert['paddle_customer_url'] === 'https://sandbox-vendors.paddle.com/customers-v2/ctm_01k7customer'
        && str_starts_with($mail->alert['attempts'][0]['paddle_url'], 'https://sandbox-vendors.paddle.com/transactions-v2/txn_'));
});

it('is internal mail: operational, requested, and without an unsubscribe header', function () {
    expect(config('email.categories.'.AbandonedCheckoutAlertMail::class))->toBe('operational')
        ->and(config('email.initiations.'.AbandonedCheckoutAlertMail::class))->toBe('requested');

    $mail = (new AbandonedCheckoutAlertMail(['user' => ['id' => 1, 'name' => 'x', 'email' => 'x@clinic.test', 'lookup_url' => 'https://formy.test/admin/lookup?user_id=1'], 'attempts' => []]))
        ->to('sales@formy.test');

    expect($mail->headers()->text)->toBe([]);
});

it('marks accounts the alert already reported in the morning digest', function () {
    $user = $this->createUser();
    abandonedCheckout($user);
    $this->artisan('formy:abandoned-checkout-alerts')->assertSuccessful();

    $digest = app(SalesDigest::class)->collect(now()->subDay());
    $row = collect($digest['checkout_interest'])->firstWhere('id', $user->id);

    expect($row['alerted_at'])->not->toBeNull()
        ->and((new SalesDigestMail($digest))->render())->toContain('התראה נשלחה');
});
