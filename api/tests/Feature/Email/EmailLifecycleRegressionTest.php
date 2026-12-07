<?php

use App\Http\Resources\FormResource;
use App\Events\Forms\FormSubmitted;
use App\Events\Models\FormCreated;
use App\Listeners\Email\AnnounceFormLifecycle;
use App\Listeners\Email\AnnounceUserRegistered;
use App\Listeners\Forms\FormSpamCheckListener;
use App\Models\Billing\Subscription;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailMessage;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Notifications\Subscription\FailedPaymentNotification;
use App\Service\Auth\EmailVerificationCodeException;
use App\Service\Auth\EmailVerificationCodeService;
use App\Service\Email\EmailAutomationEngine;
use App\Service\Email\EmailContextBuilder;
use App\Service\Email\EmailEventBus;
use Illuminate\Support\Carbon;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Queue\SyncQueue;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Symfony\Component\Mime\Email;

beforeEach(function () {
    $this->withoutExceptionHandling();
    $this->travelTo(Carbon::parse('2026-09-06 10:00:00', 'UTC'));
    config()->set([
        'mail.default' => 'array',
        'mail.mailers.array' => ['transport' => 'array'],
        'email.automations.enabled' => true,
        'email.ledger.enabled' => true,
        'email.consent.enabled' => true,
        'email.send_window.categories' => [],
        'email.sender_identity.name' => 'Formy',
        'email.sender_identity.address' => '1 Example Street, Test City, 1234567',
        'email.sender_identity.contact' => 'support@example.test',
        'cashier.webhook_secret' => 'pdl_lifecycle_test_secret',
        'pdf.enabled' => false,
    ]);
    Http::fake();
    Notification::fake();
    $this->partialMock(FormSpamCheckListener::class)->shouldReceive('handle');
});

function activateShippedLifecycleEmails(): void
{
    test()->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();
}

/**
 * Step the user away from the keyboard.
 *
 * Both sweep windows defer while somebody is in the product, and these tests
 * drive the real API as that user moments before the sweep runs — which is not
 * how the scheduler meets them in production. Saying so here keeps the
 * precondition visible, instead of leaving the outcome to depend on how
 * recently some helper happened to make a request.
 */
function lifecycleUserStepsAway(User $user): void
{
    $user->forceFill(['last_present_at' => now()->subHours(2)])->save();
}

it('retains a lifecycle fact for retry when dispatch fails before enrollment', function () {
    Event::fake([FormCreated::class]);
    $user = $this->createUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $event = new FormCreated($form);
    $bus = Mockery::mock(EmailEventBus::class);
    $bus->shouldReceive('dispatch')->once()->with('form.created', Mockery::type(Form::class))
        ->andThrow(new RuntimeException('Enrollment unavailable'));

    expect(fn () => (new AnnounceFormLifecycle($bus))->created($event))
        ->toThrow(RuntimeException::class, 'Enrollment unavailable');
    $fact = DB::table('form_email_events')->where('form_id', $form->id)->sole();
    expect($fact->processed_at)->toBeNull();

    $retry = Mockery::mock(EmailEventBus::class);
    $retry->shouldReceive('dispatch')->once()->with('form.created', Mockery::type(Form::class))->andReturn(1);
    $listener = new AnnounceFormLifecycle($retry);
    $listener->created($event);
    $listener->created($event);
    expect(DB::table('form_email_events')->where('form_id', $form->id)->sole()->processed_at)->not->toBeNull();
});

it('rolls back a dunning claim and status update when enrollment fails', function () {
    $subscription = lifecycleBillingSubscription();
    activateShippedLifecycleEmails();
    postLifecyclePaddleWebhook(lifecyclePaymentFailure($subscription));
    $pastDue = lifecycleSubscriptionUpdate($subscription, 'past_due', '2026-09-06T09:00:01Z');
    $this->mock(EmailEventBus::class)->shouldReceive('dispatch')->once()
        ->with('subscription.past_due', Mockery::type(Subscription::class), Mockery::type('array'))
        ->andThrow(new RuntimeException('Enrollment unavailable'));

    expect(fn () => postLifecyclePaddleWebhook($pastDue))->toThrow(RuntimeException::class, 'Enrollment unavailable');
    expect($subscription->fresh()->past_due_notified_transaction_id)->toBeNull()
        ->and($subscription->fresh()->status)->toBe('active')
        ->and(DB::table('paddle_webhook_events')->where('event_id', $pastDue['event_id'])->exists())->toBeFalse()
        ->and(EmailMessage::where('template_key', 'transactional.subscription-past-due')->count())->toBe(0);

    app()->forgetInstance(EmailEventBus::class);
    postLifecyclePaddleWebhook($pastDue);
    postLifecyclePaddleWebhook($pastDue);
    expect($subscription->fresh()->past_due_notified_transaction_id)->toBe('txn_lifecycle_failure')
        ->and(EmailMessage::where('template_key', 'transactional.subscription-past-due')->count())->toBe(1);
});

function lifecycleRun(string $key, User $user, ?Form $form = null): ?EmailAutomationRun
{
    return EmailAutomationRun::query()
        ->whereHas('automation', fn ($query) => $query->where('key', $key))
        ->where('user_id', $user->id)
        ->when($form, fn ($query) => $query
            ->where('subject_type', $form->getMorphClass())
            ->where('subject_id', $form->id))
        ->first();
}

function latestLifecycleMail(): Email
{
    return Mail::mailer()->getSymfonyTransport()->messages()->last()->getOriginalMessage();
}

function deferLifecycleEmails(): void
{
    config()->set([
        'email.send_window.categories' => ['transactional', 'lifecycle'],
        'email.send_window.timezone' => 'UTC',
        'email.send_window.quiet_start' => 9,
        'email.send_window.quiet_end' => 11,
        'email.send_window.shabbat' => false,
        'email.send_window.holidays' => false,
        // These tests need the hold itself. Without this, a reactive journey
        // reaching its send minutes after its trigger would skip the quiet
        // hours and there would be nothing deferred to test.
        'email.send_window.reactive_fresh_minutes' => 0,
    ]);
}

/**
 * Step past the shipped first-submission journey's short wait.
 *
 * The journey waits a few minutes so the form's own notification goes out
 * first, then checks whether it already told the owner. These forms have no
 * notification, so the email is due as soon as the wait ends.
 */
function releaseFirstSubmissionWait(): void
{
    test()->travel(6)->minutes();
    app(EmailAutomationEngine::class)->tick();
}

function runLifecycleListener(CallQueuedListener $listener): void
{
    $queue = new SyncQueue();
    $queue->setContainer(app());
    $queue->push($listener);
}

/**
 * A form created the way the editor creates one. Every new form starts with
 * an email to its owner on each response, and that email makes the lifecycle
 * "first response" message redundant, so these journeys take the owner who
 * switched it off unless a test asks to keep it.
 */
function createLifecycleFormThroughApi(User $user, Workspace $workspace, array $attributes = [], bool $keepDefaultNotification = false): Form
{
    test()->actingAsUser($user);
    $payload = (new FormResource(test()->makeForm($user, $workspace, $attributes)))->toArray(request());
    $response = test()->postJson(route('open.forms.store'), $payload)->assertSuccessful();
    $form = Form::findOrFail($response->json('form.id'));

    if (! $keepDefaultNotification) {
        \App\Models\Integration\FormIntegration::where('form_id', $form->id)->delete();
    }

    return $form;
}

function postLifecyclePaddleWebhook(array $payload): void
{
    $body = json_encode($payload, JSON_THROW_ON_ERROR);
    $timestamp = time();
    $signature = 'ts='.$timestamp.';h1='.hash_hmac(
        'sha256',
        $timestamp.':'.$body,
        'pdl_lifecycle_test_secret',
    );

    test()->call('POST', '/paddle/webhook', [], [], [], [
        'HTTP_PADDLE_SIGNATURE' => $signature,
        'CONTENT_TYPE' => 'application/json',
    ], $body)->assertOk();
}

function lifecyclePaymentFailure(Subscription $subscription, string $eventId = 'evt_payment_failed'): array
{
    return [
        'event_id' => $eventId,
        'event_type' => 'transaction.payment_failed',
        'occurred_at' => '2026-09-06T09:00:00Z',
        'data' => [
            'id' => 'txn_lifecycle_failure',
            'customer_id' => $subscription->user->customer->paddle_id,
            'subscription_id' => $subscription->paddle_id,
            'currency_code' => 'ILS',
            'details' => ['totals' => ['grand_total' => '4990']],
            'payments' => [['status' => 'error', 'error_code' => 'declined']],
        ],
    ];
}

function lifecycleSubscriptionUpdate(Subscription $subscription, string $status, string $at): array
{
    return [
        'event_id' => 'evt_subscription_'.$status.'_'.$at,
        'event_type' => 'subscription.updated',
        'occurred_at' => $at,
        'data' => [
            'id' => $subscription->paddle_id,
            'status' => $status,
            'items' => [],
        ],
    ];
}

function lifecycleBillingSubscription(): Subscription
{
    $user = test()->createUser();
    $user->customer()->create(['paddle_id' => 'ctm_lifecycle_customer']);

    return $user->subscriptions()->create([
        'paddle_id' => 'sub_lifecycle_subscription',
        'type' => 'default',
        'status' => 'active',
    ]);
}

it('renders a redeemable address-bound verification link from the real activation sweep', function () {
    $user = $this->createUser([
        'email_verified_at' => null,
        // The verification reminder is the one-day backstop now, not the
        // one-hour nudge it replaced.
        'created_at' => now()->subDays(2),
    ]);
    activateShippedLifecycleEmails();

    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();

    $run = lifecycleRun('onboarding.verify-nudge', $user);
    expect($run)->not->toBeNull();
    $html = latestLifecycleMail()->getHtmlBody();
    preg_match('/href="([^"]*signature=[^"]+)"/', $html, $match);
    expect($match)->not->toBeEmpty();

    $url = html_entity_decode($match[1], ENT_QUOTES);
    $path = parse_url($url, PHP_URL_PATH).'?'.parse_url($url, PHP_URL_QUERY);
    parse_str(parse_url($url, PHP_URL_QUERY), $query);

    expect($query['hash'])->toBe(sha1($user->email))
        ->and((int) $query['expires'])->toBe(now()->addDay()->timestamp)
        ->and(json_encode($run->context))->not->toContain('signature=')
        ->and(EmailMessage::where('email_automation_run_id', $run->id)->value('sent_at'))->not->toBeNull();

    $this->postJson($path)->assertSuccessful();
    expect($user->fresh()->email_verified_at)->not->toBeNull();
});

it('renders the stable first live owned form from the real day-one activation sweep', function () {
    $user = $this->createUser([
        'created_at' => now()->subHours(26),
        'activation_1h_checked_at' => now()->subDay(),
    ]);
    $workspace = $this->createUserWorkspace($user);
    $deleted = $this->createForm($user, $workspace, ['title' => 'Deleted form']);
    $deleted->delete();
    $first = $this->createForm($user, $workspace, ['title' => 'First live form']);
    $this->createForm($user, $workspace, ['title' => 'Newer form']);
    activateShippedLifecycleEmails();

    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();

    $run = lifecycleRun('onboarding.first-form', $user);
    expect(data_get($run?->context, 'form.id'))->toBe($first->id)
        ->and(latestLifecycleMail()->getSubject())->toContain($first->title)
        ->and(latestLifecycleMail()->getHtmlBody())->toContain($first->share_url)
        ->not->toContain($deleted->share_url);
});

it('converts only the form owners shipped user-scoped onboarding journeys through form creation', function () {
    activateShippedLifecycleEmails();
    $owner = $this->createUser(['created_at' => now()->subHours(2)]);
    $other = $this->createUser(['created_at' => now()->subHours(2)]);
    $workspace = $this->createUserWorkspace($owner);
    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();

    foreach (['onboarding.welcome', 'onboarding.no-form-nudge'] as $key) {
        expect(lifecycleRun($key, $owner)?->messages()->whereNotNull('sent_at')->exists())->toBeTrue()
            ->and(lifecycleRun($key, $other)?->messages()->whereNotNull('sent_at')->exists())->toBeTrue();
    }

    createLifecycleFormThroughApi($owner, $workspace);

    foreach (['onboarding.welcome', 'onboarding.no-form-nudge'] as $key) {
        expect(lifecycleRun($key, $owner)?->conversion_event)->toBe('form.created')
            ->and(lifecycleRun($key, $other)?->converted_at)->toBeNull();
    }
});

it('sends and attributes the shipped first-submission journey through the real submission endpoint', function () {
    $user = $this->createUser([
        'created_at' => now()->subHours(26),
        'activation_1h_checked_at' => now()->subDay(),
    ]);
    $workspace = $this->createUserWorkspace($user);
    $form = createLifecycleFormThroughApi($user, $workspace, ['title' => 'First response']);
    $other = $this->createForm($user, $workspace, ['title' => 'Still empty']);
    $form->forceFill(['created_at' => now()->subDays(2)])->save();
    $other->forceFill(['created_at' => now()->subDays(2)])->save();
    activateShippedLifecycleEmails();
    lifecycleUserStepsAway($user);
    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();
    $this->artisan('formy:send-form-no-responses-webhooks')->assertSuccessful();

    $data = $this->generateFormSubmissionData($form, ['text' => 'Private respondent answer']);
    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
    releaseFirstSubmissionWait();

    $run = lifecycleRun('engagement.first-submission', $user, $form);
    expect($run)->not->toBeNull()
        ->and($run->messages()->whereNotNull('sent_at')->count())->toBe(1)
        ->and(data_get($run->context, 'form.submissions_count'))->toBe(1)
        ->and(json_encode($run->context))->not->toContain('Private respondent answer')
        ->and(lifecycleRun('engagement.form-no-responses', $user, $form)?->conversion_event)->toBe('form.first_submission')
        ->and(lifecycleRun('engagement.form-no-responses', $user, $other)?->converted_at)->toBeNull()
        ->and(lifecycleRun('onboarding.first-form', $user)?->conversion_event)->toBe('form.first_submission');

    // "View responses" opens the owner's responses page. The public link
    // opens a blank form, which reads as an empty response.
    $html = latestLifecycleMail()->getHtmlBody();
    expect($html)->toContain('צפייה בתגובות')
        ->toContain('href="'.front_url('/forms/'.$form->slug.'/show/submissions').'"')
        ->toContain('href="'.front_url('/forms/'.$form->slug.'/show/integrations').'"')
        ->not->toContain('href="'.$form->share_url.'"');

    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
    expect($run->messages()->count())->toBe(1);
});

it('delivers shipped immediate dunning exactly once for either webhook order', function (bool $failureFirst) {
    $subscription = lifecycleBillingSubscription();
    activateShippedLifecycleEmails();
    $failure = lifecyclePaymentFailure($subscription);
    $pastDue = lifecycleSubscriptionUpdate($subscription, 'past_due', '2026-09-06T09:00:01Z');

    postLifecyclePaddleWebhook($failureFirst ? $failure : $pastDue);
    expect(EmailMessage::where('template_key', 'transactional.subscription-past-due')->count())->toBe(0);
    postLifecyclePaddleWebhook($failureFirst ? $pastDue : $failure);

    expect(EmailMessage::where('template_key', 'transactional.subscription-past-due')->whereNotNull('sent_at')->count())->toBe(1)
        ->and(latestLifecycleMail()->getHtmlBody())->toContain('₪49.90')
        ->and(latestLifecycleMail()->getHtmlBody())->toContain(front_url('/redirect/billing-portal'));
    postLifecyclePaddleWebhook($failure);
    postLifecyclePaddleWebhook($pastDue);
    postLifecyclePaddleWebhook(lifecyclePaymentFailure($subscription, 'evt_same_transaction_again'));

    expect(EmailMessage::where('template_key', 'transactional.subscription-past-due')->count())->toBe(1);
    Notification::assertNothingSent();
})->with([true, false]);

it('does not revive dunning when recovery beats delayed past-due and failure deliveries', function (string $recoveredAt, string $pastDueAt) {
    $subscription = lifecycleBillingSubscription();
    activateShippedLifecycleEmails();

    postLifecyclePaddleWebhook(lifecyclePaymentFailure($subscription));
    postLifecyclePaddleWebhook(lifecycleSubscriptionUpdate($subscription, 'active', $recoveredAt));
    postLifecyclePaddleWebhook(lifecycleSubscriptionUpdate($subscription, 'past_due', $pastDueAt));
    postLifecyclePaddleWebhook(lifecyclePaymentFailure($subscription, 'evt_delayed_failure'));
    app(EmailAutomationEngine::class)->tick();

    expect(EmailMessage::where('template_key', 'transactional.subscription-past-due')->count())->toBe(0)
        ->and($subscription->fresh()->status)->toBe('active');
    Notification::assertNothingSent();
})->with([
    'out of order' => ['2026-09-06T09:02:00Z', '2026-09-06T09:00:01Z'],
    'same timestamp' => ['2026-09-06T09:01:00Z', '2026-09-06T09:01:00Z'],
    'subsecond order' => ['2026-09-06T09:00:01.000002Z', '2026-09-06T09:00:01.000001Z'],
]);

it('never announces a rolled-back form creation to email automation', function () {
    activateShippedLifecycleEmails();
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $welcome = lifecycleRun('onboarding.welcome', $user);

    DB::beginTransaction();
    createLifecycleFormThroughApi($user, $workspace);
    expect($welcome->fresh()->converted_at)->toBeNull();
    DB::rollBack();

    expect($welcome->fresh()->converted_at)->toBeNull()
        ->and($user->forms()->count())->toBe(0);
});

it('hydrates the pinned form at delivery without using deleted or newly foreign forms', function (string $change) {
    $user = $this->createUser([
        'created_at' => now()->subHours(26),
        'activation_1h_checked_at' => now()->subDay(),
    ]);
    $other = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'Original title']);
    $this->createForm($user, $workspace, ['title' => 'Do not substitute this form']);
    activateShippedLifecycleEmails();
    deferLifecycleEmails();

    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();
    $run = lifecycleRun('onboarding.first-form', $user);
    expect($run?->next_run_at)->not->toBeNull()
        ->and($run->messages()->count())->toBe(0);

    match ($change) {
        'rename' => $form->update(['title' => 'Current title']),
        'delete' => $form->delete(),
        'transfer' => $form->update(['creator_id' => $other->id]),
    };
    $this->travelTo(now()->setHour(12));
    app(EmailAutomationEngine::class)->tick();

    if ($change === 'rename') {
        expect($run->messages()->whereNotNull('sent_at')->count())->toBe(1)
            ->and(latestLifecycleMail()->getSubject())->toContain('Current title')
            ->not->toContain('Original title');
    } else {
        expect($run->messages()->count())->toBe(0)
            ->and($run->fresh()->status)->toBeIn([
                EmailAutomationRun::STATUS_EXITED,
                EmailAutomationRun::STATUS_FAILED,
            ])
            ->and($run->fresh()->exit_reason)->toBe(EmailContextBuilder::REASON_ACTIVATION_FORM_UNAVAILABLE);
    }
})->with(['rename', 'delete', 'transfer']);

it('mints deferred verification links at delivery and leaves code cooldowns intact', function () {
    $user = $this->createUser([
        'email_verified_at' => null,
        // The verification reminder is the one-day backstop now, not the
        // one-hour nudge it replaced.
        'created_at' => now()->subDays(2),
    ]);
    activateShippedLifecycleEmails();
    deferLifecycleEmails();

    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();
    $run = lifecycleRun('onboarding.verify-nudge', $user);
    expect($run?->messages()->count())->toBe(0)
        ->and(json_encode($run?->context))->not->toContain('signature=');

    $this->travelTo(now()->addDays(3)->setHour(12));
    app(EmailVerificationCodeService::class)->requestCode($user);
    app(EmailAutomationEngine::class)->tick();

    preg_match('/href="([^"]*signature=[^"]+)"/', latestLifecycleMail()->getHtmlBody(), $match);
    expect($match)->not->toBeEmpty();
    $url = html_entity_decode($match[1], ENT_QUOTES);
    parse_str(parse_url($url, PHP_URL_QUERY), $query);
    expect((int) $query['expires'])->toBe(now()->addDay()->timestamp)
        ->and(fn () => app(EmailVerificationCodeService::class)->requestCode($user))
        ->toThrow(EmailVerificationCodeException::class);

    $this->travel(25)->hours();
    $this->postJson(parse_url($url, PHP_URL_PATH).'?'.parse_url($url, PHP_URL_QUERY))->assertStatus(400);
    expect($user->fresh()->email_verified_at)->toBeNull();
});

it('does not send a pending verification reminder after verification or an address change', function (bool $verify) {
    $user = $this->createUser([
        'email_verified_at' => null,
        // The verification reminder is the one-day backstop now, not the
        // one-hour nudge it replaced.
        'created_at' => now()->subDays(2),
    ]);
    activateShippedLifecycleEmails();
    deferLifecycleEmails();
    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();
    $run = lifecycleRun('onboarding.verify-nudge', $user);

    $user->update($verify ? ['email_verified_at' => now()] : ['email' => 'new-address@example.test']);
    $this->travelTo(now()->setHour(12));
    app(EmailAutomationEngine::class)->tick();

    expect($run->messages()->whereNotNull('sent_at')->count())->toBe(0)
        ->and(json_encode($run->fresh()->context))->not->toContain('signature=');
})->with([true, false]);

it('keeps a deferred verification run bound to its original normalized address', function (string $originalEmail, string $currentEmail, bool $sameRecipient) {
    $user = $this->createUser([
        'email' => $originalEmail,
        'email_verified_at' => null,
        // The verification reminder is the one-day backstop now, not the
        // one-hour nudge it replaced.
        'created_at' => now()->subDays(2),
    ]);
    activateShippedLifecycleEmails();
    deferLifecycleEmails();
    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();
    $run = lifecycleRun('onboarding.verify-nudge', $user);
    expect($run?->next_run_at)->not->toBeNull()
        ->and($run->email)->toBe($originalEmail);

    $user->update(['email' => $currentEmail]);
    $this->travelTo(now()->setHour(12));
    app(EmailAutomationEngine::class)->tick();
    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();
    app(EmailAutomationEngine::class)->tick();

    expect(EmailAutomationRun::where('email_automation_id', $run->email_automation_id)->count())->toBe(1)
        ->and($run->fresh()->email)->toBe($originalEmail)
        ->and($run->fresh()->user_id)->toBe($user->id)
        ->and(json_encode($run->fresh()->context))->not->toContain('signature=');

    if (! $sameRecipient) {
        expect($run->fresh()->exit_reason)->toBe(EmailContextBuilder::REASON_VERIFICATION_RECIPIENT_INELIGIBLE)
            ->and($run->messages()->count())->toBe(0)
            ->and(Mail::mailer()->getSymfonyTransport()->messages())->toBeEmpty()
            ->and($user->fresh()->email_verified_at)->toBeNull();

        return;
    }

    expect($run->messages()->whereNotNull('sent_at')->count())->toBe(1)
        ->and(mb_strtolower(latestLifecycleMail()->getTo()[0]->getAddress()))->toBe(mb_strtolower($originalEmail));
    preg_match('/href="([^"]*signature=[^"]+)"/', latestLifecycleMail()->getHtmlBody(), $match);
    expect($match)->not->toBeEmpty();
    $url = html_entity_decode($match[1], ENT_QUOTES);
    parse_str(parse_url($url, PHP_URL_QUERY), $query);
    expect($query['hash'])->toBe(sha1($user->fresh()->getEmailForVerification()));

    $this->postJson(parse_url($url, PHP_URL_PATH).'?'.parse_url($url, PHP_URL_QUERY))->assertSuccessful();
    expect($user->fresh()->email_verified_at)->not->toBeNull();
})->with([
    'changed address' => ['old@example.test', 'new@example.test', false],
    'changed mixed-case address' => ['Old@Example.Test', 'NEW@EXAMPLE.TEST', false],
    'normalized existing address' => ['Existing@Example.Test', 'existing@example.test', true],
    'case-only existing address change' => ['existing@example.test', 'Existing@Example.Test', true],
]);

it('waits for a completed response and does not repeat the first milestone after editing', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
        'editable_submissions' => true,
    ]);
    activateShippedLifecycleEmails();
    EmailAutomation::where('key', 'engagement.first-submission')->update([
        'reentry_policy' => EmailAutomation::REENTRY_ALWAYS,
    ]);
    $data = $this->generateFormSubmissionData($form);
    $response = $this->postJson(route('forms.answer', $form->slug), $data + ['is_partial' => true])
        ->assertSuccessful();
    expect(lifecycleRun('engagement.first-submission', $user, $form))->toBeNull();

    $data['submission_hash'] = $response->json('submission_hash');
    $data['expected_submission_revision'] = $form->submissions()->sole()->submission_revision;
    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
    releaseFirstSubmissionWait();
    expect(lifecycleRun('engagement.first-submission', $user, $form)?->messages()->count())->toBe(1);

    $data['expected_submission_revision'] = $form->submissions()->sole()->submission_revision;
    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
    releaseFirstSubmissionWait();
    expect(EmailMessage::where('template_key', 'lifecycle.form-first-submission')->count())->toBe(1);
});

it('does not send the first-response email when the new form already emailed its owner', function () {
    $user = $this->createUser([
        'created_at' => now()->subHours(26),
        'activation_1h_checked_at' => now()->subDay(),
    ]);
    $workspace = $this->createUserWorkspace($user);
    $form = createLifecycleFormThroughApi($user, $workspace, ['title' => 'First response'], keepDefaultNotification: true);
    $form->forceFill(['created_at' => now()->subDays(2)])->save();
    activateShippedLifecycleEmails();

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))->assertSuccessful();
    releaseFirstSubmissionWait();

    expect(EmailMessage::where('template_key', 'lifecycle.form-first-submission')->whereNotNull('sent_at')->count())->toBe(0);
});

it('claims concurrent first responses and replayed domain events once after commit', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = createLifecycleFormThroughApi($user, $workspace);
    activateShippedLifecycleEmails();
    EmailAutomation::where('key', 'engagement.first-submission')->update([
        'reentry_policy' => EmailAutomation::REENTRY_ALWAYS,
    ]);
    $events = [];
    Event::listen(FormSubmitted::class, function ($event) use (&$events) {
        $events[] = $event;
    });
    $data = $this->generateFormSubmissionData($form);

    DB::transaction(function () use ($form, $data) {
        $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
        $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
        expect(EmailMessage::where('template_key', 'lifecycle.form-first-submission')->count())->toBe(0);
    });
    releaseFirstSubmissionWait();
    expect($events)->toHaveCount(2)
        ->and(EmailMessage::where('template_key', 'lifecycle.form-first-submission')->count())->toBe(1);

    foreach (array_reverse($events) as $event) {
        Event::dispatch($event);
    }
    Event::dispatch(new FormCreated($form));
    $form->submissions()->get()->each->delete();
    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
    releaseFirstSubmissionWait();

    expect(EmailMessage::where('template_key', 'lifecycle.form-first-submission')->count())->toBe(1)
        ->and(DB::table('form_email_events')->where('form_id', $form->id)->count())->toBe(2);
});

it('does not announce a rolled-back completed response', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = createLifecycleFormThroughApi($user, $workspace);
    activateShippedLifecycleEmails();

    DB::beginTransaction();
    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))->assertSuccessful();
    expect(lifecycleRun('engagement.first-submission', $user, $form))->toBeNull();
    DB::rollBack();

    expect(lifecycleRun('engagement.first-submission', $user, $form))->toBeNull()
        ->and($form->submissions()->count())->toBe(0)
        ->and(DB::table('form_email_events')->where('form_id', $form->id)
            ->where('event_key', 'form.first_submission')->exists())->toBeFalse();
});

it('cancels shipped immediate dunning if payment recovers while delivery is deferred', function () {
    $subscription = lifecycleBillingSubscription();
    activateShippedLifecycleEmails();
    deferLifecycleEmails();
    postLifecyclePaddleWebhook(lifecyclePaymentFailure($subscription));
    postLifecyclePaddleWebhook(lifecycleSubscriptionUpdate($subscription, 'past_due', '2026-09-06T09:00:01Z'));
    $run = lifecycleRun('billing.past-due-immediate', $subscription->user);
    expect($run?->next_run_at)->not->toBeNull()
        ->and($run->messages()->count())->toBe(0);

    postLifecyclePaddleWebhook(lifecycleSubscriptionUpdate($subscription, 'active', '2026-09-06T09:02:00Z'));
    $this->travelTo(now()->setHour(12));
    app(EmailAutomationEngine::class)->tick();

    expect($run->messages()->count())->toBe(0)
        ->and($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_EXITED);
    Notification::assertNothingSent();
});

it('retains a recovery-aware fallback when only later dunning stages are active', function () {
    $subscription = lifecycleBillingSubscription();
    activateShippedLifecycleEmails();
    EmailAutomation::where('key', 'billing.past-due-immediate')->update(['status' => EmailAutomation::STATUS_PAUSED]);
    postLifecyclePaddleWebhook(lifecyclePaymentFailure($subscription));
    Notification::assertNothingSent();
    postLifecyclePaddleWebhook(lifecycleSubscriptionUpdate($subscription, 'past_due', '2026-09-06T09:00:01Z'));

    $notification = Notification::sent($subscription->user, FailedPaymentNotification::class)->first();
    expect($notification)->not->toBeNull()
        ->and($notification->shouldSend($subscription->user, 'mail'))->toBeTrue();
    postLifecyclePaddleWebhook(lifecycleSubscriptionUpdate($subscription, 'active', '2026-09-06T09:02:00Z'));
    expect($notification->shouldSend($subscription->user, 'mail'))->toBeFalse();
});

it('reconciles a later genuine failed transaction without replaying the recovered one', function () {
    $subscription = lifecycleBillingSubscription();
    activateShippedLifecycleEmails();
    postLifecyclePaddleWebhook(lifecyclePaymentFailure($subscription));
    postLifecyclePaddleWebhook(lifecycleSubscriptionUpdate($subscription, 'past_due', '2026-09-06T09:00:01Z'));
    postLifecyclePaddleWebhook(lifecycleSubscriptionUpdate($subscription, 'active', '2026-09-06T09:02:00Z'));
    postLifecyclePaddleWebhook(lifecycleSubscriptionUpdate($subscription, 'past_due', '2026-09-06T09:05:01Z'));
    postLifecyclePaddleWebhook(lifecyclePaymentFailure($subscription, 'evt_old_failure_replayed'));
    expect(EmailMessage::where('template_key', 'transactional.subscription-past-due')->count())->toBe(1);

    $failure = lifecyclePaymentFailure($subscription, 'evt_new_failure');
    $failure['occurred_at'] = '2026-09-06T09:05:00Z';
    $failure['data']['id'] = 'txn_second_lifecycle_failure';
    postLifecyclePaddleWebhook($failure);

    expect(EmailMessage::where('template_key', 'transactional.subscription-past-due')->whereNotNull('sent_at')->count())->toBe(2);
});

it('claims the activation window once when overlapping sweeps loaded the same user', function () {
    $user = $this->createUser([
        'email_verified_at' => null,
        // The verification reminder is the one-day backstop now, not the
        // one-hour nudge it replaced.
        'created_at' => now()->subDays(2),
    ]);
    activateShippedLifecycleEmails();
    EmailAutomation::where('key', 'onboarding.verify-nudge')->update([
        'reentry_policy' => EmailAutomation::REENTRY_ALWAYS,
    ]);
    $overlapped = false;
    DB::listen(function ($query) use (&$overlapped) {
        if (! $overlapped && str_starts_with($query->sql, 'select')
            && str_contains($query->sql, 'activation_1d_checked_at')) {
            $overlapped = true;
            Artisan::call('formy:send-activation-webhooks');
        }
    });

    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();

    expect($overlapped)->toBeTrue()
        ->and(EmailAutomationRun::where('user_id', $user->id)->count())->toBe(1)
        ->and(EmailMessage::where('template_key', 'transactional.user-email-unverified')->count())->toBe(1);
});

it('does not exit pending dunning for a rolled-back recovery', function () {
    $subscription = lifecycleBillingSubscription();
    activateShippedLifecycleEmails();
    deferLifecycleEmails();
    postLifecyclePaddleWebhook(lifecyclePaymentFailure($subscription));
    postLifecyclePaddleWebhook(lifecycleSubscriptionUpdate($subscription, 'past_due', '2026-09-06T09:00:01Z'));
    $run = lifecycleRun('billing.past-due-immediate', $subscription->user);

    DB::beginTransaction();
    postLifecyclePaddleWebhook(lifecycleSubscriptionUpdate($subscription, 'active', '2026-09-06T09:02:00Z'));
    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE);
    DB::rollBack();

    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->and($subscription->fresh()->status)->toBe('past_due')
        ->and(EmailMessage::where('template_key', 'transactional.subscription-payment-recovered')->count())->toBe(0);
});

it('retries a pending fallback if queueing failed without duplicating a delivered notice', function () {
    $subscription = lifecycleBillingSubscription();
    postLifecyclePaddleWebhook(lifecycleSubscriptionUpdate($subscription, 'past_due', '2026-09-06T09:00:01Z'));
    $failure = lifecyclePaymentFailure($subscription);
    Notification::shouldReceive('send')->once()->andThrow(new RuntimeException('Queue unavailable'));

    expect(fn () => postLifecyclePaddleWebhook($failure))->toThrow(RuntimeException::class, 'Queue unavailable');
    expect($subscription->fresh()->past_due_notified_transaction_id)->toBeNull()
        ->and($subscription->fresh()->past_due_email_context)->not->toBeNull()
        ->and(DB::table('paddle_webhook_events')->where('event_id', $failure['event_id'])->exists())->toBeFalse();

    Notification::fake();
    postLifecyclePaddleWebhook($failure);
    postLifecyclePaddleWebhook($failure);

    Notification::assertSentToTimes($subscription->user, FailedPaymentNotification::class, 1);
});

it('fails closed for an old queued fallback with no subscription identity', function () {
    $subscription = lifecycleBillingSubscription();
    $notification = (new ReflectionClass(FailedPaymentNotification::class))->newInstanceWithoutConstructor();

    expect($notification->shouldSend($subscription->user, 'mail'))->toBeFalse();
});

it('does not attribute a delayed form-created event to a welcome sent after creation', function () {
    activateShippedLifecycleEmails();
    Queue::fake([CallQueuedListener::class]);
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->travel(1)->minutes();
    createLifecycleFormThroughApi($user, $workspace);

    $this->travel(1)->hours();
    $welcomeJob = Queue::pushed(CallQueuedListener::class, fn ($job) => $job->class === AnnounceUserRegistered::class)->first();
    runLifecycleListener($welcomeJob);
    $welcome = lifecycleRun('onboarding.welcome', $user);
    expect($welcome?->messages()->whereNotNull('sent_at')->count())->toBe(1);

    $createdJob = Queue::pushed(CallQueuedListener::class, fn ($job) => $job->class === AnnounceFormLifecycle::class)->first();
    runLifecycleListener($createdJob);

    expect($welcome->fresh()->converted_at)->toBeNull();
});

it('uses the real completion time when the first-response listener runs after activation mail', function () {
    $user = $this->createUser([
        'created_at' => now()->subHours(26),
        'activation_1h_checked_at' => now()->subDay(),
    ]);
    $workspace = $this->createUserWorkspace($user);
    $form = createLifecycleFormThroughApi($user, $workspace);
    activateShippedLifecycleEmails();
    deferLifecycleEmails();
    lifecycleUserStepsAway($user);
    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();
    $run = lifecycleRun('onboarding.first-form', $user);

    Queue::fake([CallQueuedListener::class]);
    $this->travel(1)->minutes();
    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))->assertSuccessful();
    $this->travelTo(now()->setHour(12));
    app(EmailAutomationEngine::class)->tick();
    expect($run->messages()->whereNotNull('sent_at')->count())->toBe(1);

    $submittedJob = Queue::pushed(CallQueuedListener::class, fn ($job) => $job->class === AnnounceFormLifecycle::class)->first();
    runLifecycleListener($submittedJob);

    expect($run->fresh()->converted_at)->toBeNull();
});

it('retains the first completion when an older partial response completes and listeners run out of order', function () {
    $user = $this->actingAsBusinessUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['enable_partial_submissions' => true]);
    activateShippedLifecycleEmails();
    EmailAutomation::where('key', 'engagement.first-submission')->update([
        'reentry_policy' => EmailAutomation::REENTRY_ALWAYS,
    ]);
    Queue::fake([CallQueuedListener::class]);
    $data = $this->generateFormSubmissionData($form);
    $partial = $this->postJson(route('forms.answer', $form->slug), $data + ['is_partial' => true])
        ->assertSuccessful();
    $this->travel(1)->minutes();
    $firstCompletedAt = now();
    $this->postJson(route('forms.answer', $form->slug), $data)->assertSuccessful();
    $this->travel(1)->minutes();
    $this->postJson(route('forms.answer', $form->slug), $data + [
        'submission_hash' => $partial->json('submission_hash'),
        'expected_submission_revision' => $partial->json('submission_revision'),
    ])
        ->assertSuccessful();

    Queue::pushed(CallQueuedListener::class, fn ($job) => $job->class === AnnounceFormLifecycle::class)
        ->reverse()->each(fn ($job) => runLifecycleListener($job));
    releaseFirstSubmissionWait();

    $occurredAt = DB::table('form_email_events')->where('form_id', $form->id)
        ->where('event_key', 'form.first_submission')->value('created_at');
    expect(Carbon::parse($occurredAt)->timestamp)->toBe($firstCompletedAt->timestamp)
        ->and(EmailMessage::where('template_key', 'lifecycle.form-first-submission')->count())->toBe(1);
});
