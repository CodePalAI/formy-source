<?php

use App\Listeners\Forms\FormSpamCheckListener;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailJourneyEvent;
use App\Models\Email\EmailMessage;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\User;
use App\Service\Email\EmailAutomationEngine;
use App\Service\Email\Recovery\RecoveryDecision;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Symfony\Component\Mime\Email;

/**
 * The evening a real signup got his welcome and his "first response" email
 * fourteen hours late, out of order, and one of them redundant.
 *
 * Sat 2026-10-03, Israel time: he signed up at 21:09, two minutes after
 * Shabbat and Shemini Atzeret had both gone out. By 21:11 he had a public
 * form that emailed him every response, and the first response came at 21:14.
 * Quiet hours (21:00-08:00) held both journeys. A timezone slip then released
 * them at 11:10 and 11:15 instead of 08:10. By then his welcome asked him to
 * create the form he had built the night before, and "your first response
 * arrived" followed four notifications that had each already told him so.
 *
 * These replay that evening against the shipped journeys and templates.
 */
beforeEach(function () {
    config()->set([
        'mail.default' => 'array',
        'mail.mailers.array' => ['transport' => 'array'],
        'email.automations.enabled' => true,
        'email.ledger.enabled' => true,
        'email.consent.enabled' => true,
        'email.send_window.categories' => ['lifecycle', 'marketing'],
        'email.send_window.timezone' => 'Asia/Jerusalem',
        'email.send_window.shabbat' => true,
        'email.send_window.holidays' => true,
        'email.send_window.reactive_fresh_minutes' => 30,
        'email.sender_identity.name' => 'Formy',
        'email.sender_identity.address' => '1 Example Street, Test City, 1234567',
        'email.sender_identity.contact' => 'support@example.test',
        'pdf.enabled' => false,
    ]);
    Http::fake();
    Notification::fake();
    $this->partialMock(FormSpamCheckListener::class)->shouldReceive('handle');

    $this->travelTo(timingAt('2026-10-01 12:00'));
    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();
});

function timingAt(string $israelTime): Carbon
{
    return Carbon::parse($israelTime, 'Asia/Jerusalem');
}

function timingRun(string $key, User $user, ?Form $form = null): ?EmailAutomationRun
{
    return EmailAutomationRun::query()
        ->whereHas('automation', fn ($query) => $query->where('key', $key))
        ->where('user_id', $user->id)
        ->when($form, fn ($query) => $query
            ->where('subject_type', $form->getMorphClass())
            ->where('subject_id', $form->id))
        ->first();
}

/**
 * @return array<int, Email>
 */
function timingMailTo(User $user, string $templateKey): array
{
    $subjects = EmailMessage::query()
        ->where('template_key', $templateKey)
        ->whereNotNull('sent_at')
        ->pluck('subject')
        ->all();

    return Mail::mailer('array')->getSymfonyTransport()->messages()
        ->map(fn ($sent) => $sent->getOriginalMessage())
        ->filter(fn ($message) => $message instanceof Email
            && collect($message->getTo())->contains(fn ($address) => $address->getAddress() === $user->email)
            && in_array($message->getSubject(), $subjects, true))
        ->values()
        ->all();
}

function timingJournal(EmailAutomationRun $run)
{
    return EmailJourneyEvent::query()
        ->where('automation_run_id', $run->id)
        ->orderBy('id')
        ->get();
}

/**
 * A public form that emails its owner on every response, like his.
 */
function timingFormNotifyingOwner(User $user): Form
{
    $form = test()->createForm($user, test()->createUserWorkspace($user), ['visibility' => 'public']);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => [
            'send_to' => $user->email,
            'sender_name' => 'Formy',
            'subject' => 'New response',
            'email_content' => 'You have a new response.',
            'include_submission_data' => true,
        ],
    ]);

    return $form;
}

function timingRespond(Form $form): void
{
    test()->postJson(
        route('forms.answer', $form->slug),
        test()->generateFormSubmissionData($form),
    )->assertSuccessful();
}

it('welcomes a 21:09 signup at 21:09, not the next morning', function () {
    $this->travelTo(timingAt('2026-10-03 21:09'));
    Log::spy();

    $user = User::factory()->create();

    $run = timingRun('onboarding.welcome', $user);
    $welcome = timingMailTo($user, 'lifecycle.user-registered');

    expect($run->status)->toBe(EmailAutomationRun::STATUS_COMPLETED)
        ->and($welcome)->toHaveCount(1)
        ->and(timingJournal($run)->where('decision', RecoveryDecision::DEFER))->toBeEmpty()
        // No form yet, so the unadapted copy.
        ->and($welcome[0]->getHtmlBody())->toContain('יצירת הטופס הראשון')
        ->and($welcome[0]->getHtmlBody())->toContain('אם לא עשיתם זאת עדיין')
        ->and($welcome[0]->getHtmlBody())->not->toContain('לטפסים שלי');

    // The transport gate agrees with the engine instead of logging a
    // cancellation it would have made.
    Log::shouldNotHaveReceived('info', ['Contact policy would have cancelled this email', Mockery::any()]);
});

it('holds a welcome first evaluated after the fresh window until the morning', function () {
    $this->travelTo(timingAt('2026-10-03 21:09'));
    $user = User::factory()->createQuietly();
    $run = EmailAutomationRun::factory()->create([
        'email_automation_id' => EmailAutomation::where('key', 'onboarding.welcome')->sole()->id,
        'user_id' => $user->id,
        'email' => $user->email,
        'subject_type' => $user->getMorphClass(),
        'subject_id' => $user->id,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'current_position' => 0,
        'next_run_at' => now(),
        'is_shadow' => false,
        'created_at' => now(),
    ]);

    // A worker that was down for 36 minutes, say.
    $this->travelTo(timingAt('2026-10-03 21:45'));
    app(EmailAutomationEngine::class)->tick();

    $run->refresh();
    $hold = timingJournal($run)->sole();

    expect($run->status)->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->and(timingMailTo($user, 'lifecycle.user-registered'))->toBeEmpty()
        ->and($hold->decision)->toBe(RecoveryDecision::DEFER)
        ->and($hold->reason)->toBe(RecoveryDecision::REASON_SEND_WINDOW)
        ->and($hold->context['detail'])->toBe('quiet_hours')
        // 08:00 in Israel, stored as the same instant. It used to be stored as
        // 08:00 UTC, which is why the real welcome went out at 11:10.
        ->and($run->next_run_at->equalTo(timingAt('2026-10-04 08:00')))->toBeTrue();

    $this->travelTo(timingAt('2026-10-04 07:59'));
    app(EmailAutomationEngine::class)->tick();
    expect(timingMailTo($user, 'lifecycle.user-registered'))->toBeEmpty();

    $this->travelTo(timingAt('2026-10-04 08:00'));
    app(EmailAutomationEngine::class)->tick();
    expect(timingMailTo($user, 'lifecycle.user-registered'))->toHaveCount(1);
});

it('still holds a fresh welcome over Shabbat', function () {
    // Friday night, after candle-lighting, also the eve of Shemini Atzeret.
    $this->travelTo(timingAt('2026-10-02 19:30'));

    $user = User::factory()->create();
    $run = timingRun('onboarding.welcome', $user);
    $hold = timingJournal($run)->sole();

    expect($run->status)->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->and(timingMailTo($user, 'lifecycle.user-registered'))->toBeEmpty()
        ->and($hold->reason)->toBe(RecoveryDecision::REASON_SEND_WINDOW)
        ->and($hold->context['detail'])->toBe('shabbat')
        // Out on Saturday night, not held on until Sunday morning: quiet hours
        // were lifted for the fresh welcome when the retry was worked out.
        ->and($run->next_run_at->between(timingAt('2026-10-03 18:30'), timingAt('2026-10-03 20:00')))->toBeTrue();
});

it('sends the adapted welcome to somebody who built a form while it was held', function () {
    $this->travelTo(timingAt('2026-10-02 19:30'));
    $user = User::factory()->create();
    $run = timingRun('onboarding.welcome', $user);
    expect($run->status)->toBe(EmailAutomationRun::STATUS_ACTIVE);

    $this->travelTo(timingAt('2026-10-02 19:40'));
    timingFormNotifyingOwner($user);

    $this->travelTo($run->fresh()->next_run_at);
    app(EmailAutomationEngine::class)->tick();

    $welcome = timingMailTo($user, 'lifecycle.user-registered');
    expect($welcome)->toHaveCount(1);
    $html = $welcome[0]->getHtmlBody();
    $sent = timingJournal($run)->where('decision', RecoveryDecision::SEND)->sole();

    expect($html)->toContain('לטפסים שלי')
        ->and($html)->toContain('/home')
        ->and($html)->toContain('כבר יצרתם את הטופס הראשון')
        ->and($html)->toContain('בוואטסאפ')
        ->and($html)->not->toContain('יצירת הטופס הראשון')
        ->and($html)->not->toContain('אם לא עשיתם זאת עדיין')
        ->and($html)->not->toContain('/forms/create')
        ->and($html)->not->toContain('לבחור תבנית מוכנה')
        ->and($html)->not->toContain('לחבר התראה במייל')
        ->and($sent->reason)->toBe(RecoveryDecision::REASON_GOAL_REACHED_VARIANT)
        ->and($sent->email_message_id)->toBe(
            EmailMessage::where('template_key', 'lifecycle.user-registered')->sole()->id,
        );
});

it('skips "your first response arrived" when the form already emailed the owner that response', function () {
    $this->travelTo(timingAt('2026-10-03 21:09'));
    $user = User::factory()->create();

    $this->travelTo(timingAt('2026-10-03 21:11'));
    $form = timingFormNotifyingOwner($user);

    $this->travelTo(timingAt('2026-10-03 21:14'));
    timingRespond($form);
    $run = timingRun('engagement.first-submission', $user, $form);

    // Parked for the form's own notification to go first.
    expect($run->status)->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->and($form->integrations()->sole()->events()->where('status', 'success')->exists())->toBeTrue();

    $this->travelTo(timingAt('2026-10-03 21:20'));
    app(EmailAutomationEngine::class)->tick();

    $run->refresh();
    $exit = timingJournal($run)->sole();

    expect($run->status)->toBe(EmailAutomationRun::STATUS_EXITED)
        ->and(EmailMessage::where('template_key', 'lifecycle.form-first-submission')->exists())->toBeFalse()
        ->and($exit->decision)->toBe(RecoveryDecision::EXIT)
        ->and($exit->reason)->toBe(RecoveryDecision::REASON_ALREADY_NOTIFIED)
        ->and($exit->context['condition'])->toBe('form.owner_not_already_notified')
        // The welcome went out at signup, before any of this.
        ->and(timingMailTo($user, 'lifecycle.user-registered'))->toHaveCount(1);
});

it('still sends "your first response arrived" at night when nothing else told the owner', function () {
    $this->travelTo(timingAt('2026-10-03 21:09'));
    $user = User::factory()->create();
    $form = $this->createForm($user, $this->createUserWorkspace($user), ['visibility' => 'public']);

    $this->travelTo(timingAt('2026-10-03 21:14'));
    timingRespond($form);

    $this->travelTo(timingAt('2026-10-03 21:20'));
    app(EmailAutomationEngine::class)->tick();

    expect(timingRun('engagement.first-submission', $user, $form)->status)->toBe(EmailAutomationRun::STATUS_COMPLETED)
        ->and(timingMailTo($user, 'lifecycle.form-first-submission'))->toHaveCount(1);
});

it('skips a held "first response" email once more responses have arrived', function () {
    $this->travelTo(timingAt('2026-10-02 19:20'));
    $user = User::factory()->create();
    $form = $this->createForm($user, $this->createUserWorkspace($user), ['visibility' => 'public']);

    $this->travelTo(timingAt('2026-10-02 19:30'));
    timingRespond($form);
    $run = timingRun('engagement.first-submission', $user, $form);

    $this->travelTo(timingAt('2026-10-02 19:36'));
    app(EmailAutomationEngine::class)->tick();
    expect(timingJournal($run->refresh())->sole()->context['detail'])->toBe('shabbat');

    $this->travelTo(timingAt('2026-10-03 10:00'));
    timingRespond($form);
    timingRespond($form);

    $this->travelTo($run->next_run_at);
    app(EmailAutomationEngine::class)->tick();

    $run->refresh();
    expect($run->status)->toBe(EmailAutomationRun::STATUS_EXITED)
        ->and(EmailMessage::where('template_key', 'lifecycle.form-first-submission')->exists())->toBeFalse()
        ->and(timingJournal($run)->last()->reason)->toBe(RecoveryDecision::REASON_SUPERSEDED_BY_RESPONSES);
});

it('still holds proactive lifecycle mail during quiet hours', function () {
    // A Wednesday night, no festival.
    $this->travelTo(timingAt('2026-10-07 21:30'));
    $user = User::factory()->createQuietly(['created_at' => now()->subDay()]);
    $run = EmailAutomationRun::factory()->create([
        'email_automation_id' => EmailAutomation::where('key', 'onboarding.no-form-nudge')->sole()->id,
        'user_id' => $user->id,
        'email' => $user->email,
        'subject_type' => $user->getMorphClass(),
        'subject_id' => $user->id,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'current_position' => 0,
        'next_run_at' => now(),
        'is_shadow' => false,
        'created_at' => now(),
    ]);

    app(EmailAutomationEngine::class)->tick();

    $run->refresh();
    $hold = timingJournal($run)->sole();

    expect($run->status)->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->and(EmailMessage::where('email_automation_run_id', $run->id)->exists())->toBeFalse()
        ->and($hold->reason)->toBe(RecoveryDecision::REASON_SEND_WINDOW)
        ->and($hold->context['detail'])->toBe('quiet_hours')
        ->and($run->next_run_at->equalTo(timingAt('2026-10-08 08:00')))->toBeTrue();
});

it('writes down a journey ended early by its exit event', function () {
    $this->travelTo(timingAt('2026-10-07 12:00'));
    $user = User::factory()->createQuietly(['created_at' => now()->subDay()]);
    $run = EmailAutomationRun::factory()->create([
        'email_automation_id' => EmailAutomation::where('key', 'onboarding.no-form-nudge')->sole()->id,
        'user_id' => $user->id,
        'email' => $user->email,
        'subject_type' => $user->getMorphClass(),
        'subject_id' => $user->id,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'current_position' => 2,
        'next_run_at' => now()->addDay(),
        'is_shadow' => false,
    ]);

    $this->createForm($user, $this->createUserWorkspace($user));

    $exit = timingJournal($run)->sole();
    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_EXITED)
        ->and($exit->decision)->toBe(RecoveryDecision::EXIT)
        ->and($exit->reason)->toBe(RecoveryDecision::REASON_STAGE_ADVANCED)
        ->and($exit->context['event'])->toBe('form.created');
});
