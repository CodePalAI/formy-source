<?php

use App\Http\Controllers\SubscriptionController;
use App\Mail\PlanTrialLastDayEmail;
use App\Mail\PlanTrialMidpointEmail;
use App\Mail\PlanTrialStartedEmail;
use App\Mail\ProGrantEndedEmail;
use App\Mail\ProGrantExpiringSoonEmail;
use App\Models\Billing\ProGrantOffer;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Admin\GrantDuration;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\PlanTrialService;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

/**
 * The trial's whole email lifecycle: the start receipt, the halfway check-in,
 * the reminder three days out, the last-day reminder and the "trial ended"
 * email, each once and in that order, each with the account's own numbers.
 *
 * Dates are November 2026, clear of any festival. The send window is off
 * unless a test turns it on; PlanTrialEmailWindowTest covers the reminder's
 * and the ended email's holds.
 */
beforeEach(function () {
    config([
        'formy.plan_trial.enabled' => true,
        'formy.plan_trial.tier' => 'basic',
        'formy.plan_trial.days' => 14,
        'formy.plan_trial.start' => 'offer',
        'formy.pricing_enabled' => true,
        'email.send_window.categories' => [],
    ]);
    Mail::fake();
    Cache::flush();
    // See PlanTrialTest: the subscription listener stays where production runs it.
    Queue::fake([CallQueuedListener::class]);
});

afterEach(function () {
    Carbon::setTestNow();
});

/** Moves the clock to a wall time in Israel. */
function trialLifecycleAt(string $local): Carbon
{
    $at = Carbon::parse($local, 'Asia/Jerusalem')->utc();
    Carbon::setTestNow($at);

    return $at;
}

/**
 * A Free owner with a public signature form who starts the trial now.
 *
 * @return array{0: User, 1: \App\Models\Forms\Form, 2: ProGrantOffer}
 */
function trialLifecycleStart($test, array $userAttributes = ['name' => 'נועה כהן']): array
{
    $user = $test->createUser($userAttributes);
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace, [
        'visibility' => 'public',
        'properties' => [['id' => 'sig_1', 'name' => 'חתימה', 'type' => 'signature', 'required' => true, 'hidden' => false]],
    ]);
    $offer = app(PlanTrialService::class)->startByOffer($user, $form, 'share_page');
    expect($offer)->toBeInstanceOf(ProGrantOffer::class);
    $user->flushCache();

    return [$user, $form, $offer];
}

function trialLifecycleSign(\App\Models\Forms\Form $form, int $signed, int $unsigned = 0): void
{
    for ($i = 0; $i < $signed; $i++) {
        FormSubmission::forceCreate(['form_id' => $form->id, 'status' => 'completed', 'is_signed' => true, 'data' => []]);
    }
    for ($i = 0; $i < $unsigned; $i++) {
        FormSubmission::forceCreate(['form_id' => $form->id, 'status' => 'completed', 'is_signed' => false, 'data' => []]);
    }
}

function trialLifecycleRun($test): void
{
    $test->artisan('subscriptions:process-pro-grants')->assertSuccessful();
}

it('sends every lifecycle email once, in order, from the start to the end of the trial', function () {
    trialLifecycleAt('2026-11-01 10:00'); // Sunday
    [$user, $form] = trialLifecycleStart($this);
    Mail::assertSent(PlanTrialStartedEmail::class, 1);

    // Day 3: nothing is due.
    trialLifecycleAt('2026-11-04 10:00');
    trialLifecycleSign($form, 6, 2);
    trialLifecycleRun($this);
    Mail::assertNotSent(PlanTrialMidpointEmail::class);

    // Day 7, halfway: the check-in, and only once however often the job runs.
    trialLifecycleAt('2026-11-08 10:00');
    trialLifecycleRun($this);
    trialLifecycleAt('2026-11-08 11:00');
    trialLifecycleRun($this);
    Mail::assertSent(PlanTrialMidpointEmail::class, 1);
    Mail::assertNotSent(ProGrantExpiringSoonEmail::class);

    // Day 11: three days left, the reminder.
    trialLifecycleAt('2026-11-12 10:00');
    trialLifecycleRun($this);
    Mail::assertSent(ProGrantExpiringSoonEmail::class, fn ($mail) => ! $mail instanceof PlanTrialLastDayEmail);
    Mail::assertNotSent(PlanTrialLastDayEmail::class);

    // Day 13: the last 24 hours, the last-day reminder.
    trialLifecycleAt('2026-11-14 10:30');
    trialLifecycleRun($this);
    trialLifecycleAt('2026-11-14 11:30');
    trialLifecycleRun($this);
    Mail::assertSent(PlanTrialLastDayEmail::class, 1);

    // Day 14: the trial ends and says so.
    trialLifecycleAt('2026-11-15 10:30');
    trialLifecycleRun($this);
    Mail::assertSent(ProGrantEndedEmail::class, 1);

    // The reminder is the parent class of the last-day email: one of each.
    expect(Mail::sent(ProGrantExpiringSoonEmail::class)->reject(fn ($mail) => $mail instanceof PlanTrialLastDayEmail))->toHaveCount(1);
    $offer = ProGrantOffer::where('user_id', $user->id)->sole();
    expect($offer->midpoint_sent_at)->not->toBeNull()
        ->and($offer->reminder_sent_at)->not->toBeNull()
        ->and($offer->last_day_sent_at)->not->toBeNull()
        ->and($offer->status)->toBe(ProGrantOffer::STATUS_ENDED);
    $user->flushCache();
    expect($user->fresh()->plan_tier)->toBe('free');
});

it('checks in halfway with what the trial has done so far, and a quiet link for whoever has decided', function () {
    trialLifecycleAt('2026-11-01 10:00');
    [$user, $form] = trialLifecycleStart($this);
    trialLifecycleAt('2026-11-03 12:00');
    trialLifecycleSign($form, 4, 3);
    // A second form that collected a response; a draft response is not one.
    $second = $this->createForm($user, $form->workspace, ['visibility' => 'public']);
    FormSubmission::forceCreate(['form_id' => $second->id, 'status' => 'completed', 'is_signed' => false, 'data' => []]);
    FormSubmission::forceCreate(['form_id' => $second->id, 'status' => 'partial', 'is_signed' => false, 'data' => []]);

    trialLifecycleAt('2026-11-08 10:00');
    trialLifecycleRun($this);

    Mail::assertSent(PlanTrialMidpointEmail::class, function (PlanTrialMidpointEmail $mail) use ($user) {
        $html = $mail->render();

        return $mail->hasTo($user->email)
            && $mail->trialSummary['forms'] === 2
            && $mail->trialSummary['signed'] === 4
            && $mail->trialSummary['responses'] === 8
            && $mail->trialSummary['checkout_tier'] === 'lite'
            && str_contains($mail->trialSummary['checkout_url'], '/redirect/checkout?plan=lite&source_surface=email&gate=trial_midpoint_email')
            && $mail->subject === 'עברה חצי מתקופת הניסיון במסלול '.PlanPolicy::tierLabel('basic')
            && str_contains($html, 'עד עכשיו בתקופת הניסיון:')
            && str_contains($html, 'טפסים שקיבלו תגובות: 2')
            && str_contains($html, 'מסמכים חתומים: 4')
            && str_contains($html, 'תגובות: 8')
            && str_contains($html, '15 בנובמבר 2026')
            && str_contains($html, 'לטפסים שלי')
            && str_contains($html, 'כבר יודעים שתרצו להמשיך?')
            && str_contains($html, '3 ימים לפני הסוף נשלח לכם תזכורת')
            // A check-in, not the end: none of the end's consequences yet.
            && ! str_contains($html, 'לא יוכל לחתום עליהם עד החודש הבא')
            && ! str_contains($html, ':plan')
            && ! str_contains($html, ':date')
            && ! str_contains($html, 'messages.mail.');
    });
});

it('checks in on an unused trial with the quickest way to try it, and no checkout', function () {
    trialLifecycleAt('2026-11-01 10:00');
    trialLifecycleStart($this);

    trialLifecycleAt('2026-11-08 10:00');
    trialLifecycleRun($this);

    Mail::assertSent(PlanTrialMidpointEmail::class, function (PlanTrialMidpointEmail $mail) {
        $html = $mail->render();

        return $mail->trialSummary === null
            && str_contains($html, 'ועוד לא התקבלו בה תגובות')
            && ! str_contains($html, '/redirect/checkout')
            && ! str_contains($html, 'מסמכים חתומים: 0')
            && str_contains($html, 'לטפסים שלי');
    });
});

it('skips the check-in when the trial is already inside the reminder\'s days', function () {
    // A six-day trial is halfway with three days left: the reminder covers it.
    config(['formy.plan_trial.days' => 6]);
    trialLifecycleAt('2026-11-01 10:00');
    trialLifecycleStart($this);

    trialLifecycleAt('2026-11-04 10:30');
    trialLifecycleRun($this);

    Mail::assertNotSent(PlanTrialMidpointEmail::class);
    Mail::assertSent(ProGrantExpiringSoonEmail::class, 1);
});

it('reminds on the last day with the hour it ends, the numbers, the checkout and what doing nothing means', function (string $now, int $tomorrow, string $subject) {
    trialLifecycleAt('2026-11-01 10:00');
    [$user, $form] = trialLifecycleStart($this);
    trialLifecycleAt('2026-11-05 10:00');
    trialLifecycleSign($form, 30);

    trialLifecycleAt($now);
    trialLifecycleRun($this);

    Mail::assertSent(PlanTrialLastDayEmail::class, function (PlanTrialLastDayEmail $mail) use ($user, $tomorrow, $subject) {
        $html = $mail->render();

        return $mail->hasTo($user->email)
            && $mail->copy === 'plan_trial_last_day'
            && $mail->endsTomorrow === $tomorrow
            && $mail->subject === str_replace(':plan', PlanPolicy::tierLabel('basic'), $subject)
            && $mail->trialSummary['signed'] === 30
            && $mail->trialSummary['checkout_tier'] === 'basic'
            && str_contains($mail->trialSummary['checkout_url'], '/redirect/checkout?plan=basic&source_surface=email&gate=trial_last_day_email')
            && str_contains($html, 'בשעה 10:00')
            && str_contains($html, '15 בנובמבר 2026, 10:00')
            && str_contains($html, 'נשארו פחות מ-24 שעות')
            && str_contains($html, 'מסמכים חתומים: 30')
            && str_contains($html, 'מעבר למנוי '.PlanPolicy::tierLabel('basic', 'he'))
            && str_contains($html, 'לא יוכל לחתום עליהם עד החודש הבא')
            && str_contains($html, 'אם לא תעשו דבר, לא תחויבו')
            && ! str_contains($html, ':time')
            && ! str_contains($html, 'messages.mail.');
    });
})->with([
    'the evening before' => ['2026-11-14 18:00', 1, 'תקופת הניסיון במסלול :plan מסתיימת מחר'],
    'the morning it ends' => ['2026-11-15 08:00', 0, 'תקופת הניסיון במסלול :plan מסתיימת היום'],
]);

it('sends the last-day reminder alone when the earlier reminder never went', function () {
    trialLifecycleAt('2026-11-01 10:00');
    trialLifecycleStart($this);

    // The job did not reach this trial until its last day.
    trialLifecycleAt('2026-11-14 18:00');
    trialLifecycleRun($this);
    trialLifecycleAt('2026-11-14 19:00');
    trialLifecycleRun($this);

    Mail::assertSent(PlanTrialLastDayEmail::class, 1);
    expect(Mail::sent(ProGrantExpiringSoonEmail::class)->reject(fn ($mail) => $mail instanceof PlanTrialLastDayEmail))->toHaveCount(0);
});

it('waits for the last-day reminder until the earlier one is twelve hours old', function () {
    trialLifecycleAt('2026-11-01 10:00');
    [, , $offer] = trialLifecycleStart($this);
    // The three-day reminder went late, held over a closed window.
    $offer->forceFill(['reminder_sent_at' => Carbon::parse('2026-11-14 12:00', 'Asia/Jerusalem')->utc()])->save();

    trialLifecycleAt('2026-11-14 18:00');
    trialLifecycleRun($this);
    Mail::assertNotSent(PlanTrialLastDayEmail::class);

    trialLifecycleAt('2026-11-15 00:30');
    trialLifecycleRun($this);
    Mail::assertSent(PlanTrialLastDayEmail::class, 1);
});

it('holds the last-day reminder through the night and sends it in the morning', function () {
    config([
        'email.send_window.categories' => ['lifecycle', 'marketing'],
        'email.send_window.quiet_start' => 21,
        'email.send_window.quiet_end' => 8,
        'email.send_window.shabbat' => true,
    ]);

    // Started at 22:00: the last day opens at 22:00 and the trial ends at
    // 22:00 the next day. Held overnight, sent at 08:00.
    trialLifecycleAt('2026-11-01 22:00');
    trialLifecycleStart($this);
    ProGrantOffer::query()->update(['midpoint_sent_at' => Carbon::now(), 'reminder_sent_at' => Carbon::now()]);
    trialLifecycleAt('2026-11-14 22:30');
    trialLifecycleRun($this);
    Mail::assertNotSent(PlanTrialLastDayEmail::class);
    expect(ProGrantOffer::query()->sole()->last_day_held_until->equalTo(Carbon::parse('2026-11-15 08:00', 'Asia/Jerusalem')))->toBeTrue();

    trialLifecycleAt('2026-11-15 08:00');
    trialLifecycleRun($this);
    Mail::assertSent(PlanTrialLastDayEmail::class, 1);
});

it('does not send a last-day reminder held past the end of the trial', function () {
    config([
        'email.send_window.categories' => ['lifecycle', 'marketing'],
        'email.send_window.quiet_start' => 21,
        'email.send_window.quiet_end' => 8,
        'email.send_window.shabbat' => true,
    ]);

    // Ends Saturday 2026-11-21 at 12:00. Its last day is Shabbat from Friday
    // noon: the window is closed until after the trial ends.
    trialLifecycleAt('2026-11-07 12:00');
    trialLifecycleStart($this);
    ProGrantOffer::query()->update(['midpoint_sent_at' => Carbon::now(), 'reminder_sent_at' => Carbon::now()]);
    foreach (['2026-11-20 18:00', '2026-11-21 08:00', '2026-11-21 11:00', '2026-11-21 21:00', '2026-11-22 08:00'] as $at) {
        trialLifecycleAt($at);
        trialLifecycleRun($this);
    }

    Mail::assertNotSent(PlanTrialLastDayEmail::class);
    Mail::assertSent(ProGrantEndedEmail::class, 1);
});

it('sends neither the check-in nor the last-day reminder for a staff gift', function () {
    trialLifecycleAt('2026-11-01 10:00');
    $user = $this->createUser();
    $grants = app(AdminSubscriptionService::class);
    $grants->acceptOffer($grants->createOffer($user, 'pro', GrantDuration::days(14)));

    foreach (['2026-11-08 10:00', '2026-11-12 10:00', '2026-11-14 18:00', '2026-11-15 11:00'] as $at) {
        trialLifecycleAt($at);
        trialLifecycleRun($this);
    }

    Mail::assertNotSent(PlanTrialMidpointEmail::class);
    Mail::assertNotSent(PlanTrialLastDayEmail::class);
    Mail::assertSent(ProGrantExpiringSoonEmail::class, fn ($mail) => $mail->copy === 'plan_grant_expiring_soon');
    Mail::assertSent(ProGrantEndedEmail::class, fn ($mail) => $mail->copy === 'plan_grant_ended');
});

it('sends neither when something else now supplies the plan', function () {
    trialLifecycleAt('2026-11-01 10:00');
    [$user] = trialLifecycleStart($this);
    $user->subscriptions()->create(['type' => 'enterprise', 'paddle_id' => 'sub_' . Str::lower(Str::random(26)), 'status' => 'active']);
    $user->flushCache();

    foreach (['2026-11-08 10:00', '2026-11-14 18:00'] as $at) {
        trialLifecycleAt($at);
        trialLifecycleRun($this);
    }

    Mail::assertNotSent(PlanTrialMidpointEmail::class);
    Mail::assertNotSent(PlanTrialLastDayEmail::class);
});

it('accepts the new emails\' checkout gates and files the emails as proactive lifecycle mail', function () {
    expect(SubscriptionController::CHECKOUT_GATES)->toContain('trial_midpoint_email', 'trial_last_day_email')
        ->and(config('email.categories.' . PlanTrialMidpointEmail::class))->toBe('lifecycle')
        ->and(config('email.categories.' . PlanTrialLastDayEmail::class))->toBe('lifecycle')
        ->and(config('email.initiations.' . PlanTrialMidpointEmail::class))->toBe('proactive')
        ->and(config('email.initiations.' . PlanTrialLastDayEmail::class))->toBe('proactive');
});

it('renders both new emails without placeholders, for a trial that ends today', function () {
    trialLifecycleAt('2026-11-15 08:00');
    $user = User::factory()->create(['name' => 'רות לוי']);
    $summary = ['forms' => 1, 'signed' => 3, 'responses' => 4, 'free_signed' => 5, 'checkout_tier' => 'lite', 'checkout_signed' => 25, 'checkout_url' => 'https://formy.test/redirect/checkout?plan=lite'];

    $midpointMail = new PlanTrialMidpointEmail($user, Carbon::now()->addDays(7), 'https://formy.test/home', 'basic', $summary);
    $lastDayMail = new PlanTrialLastDayEmail($user, Carbon::parse('2026-11-15 22:00', 'Asia/Jerusalem'), 'https://formy.test/pricing', 'basic', $summary);
    $midpoint = $midpointMail->render();
    $lastDay = $lastDayMail->render();

    foreach ([$midpoint, $lastDay] as $html) {
        expect($html)->toContain('רות')
            ->toContain('טפסים שקיבלו תגובות: 1')
            ->not->toContain(':plan')
            ->not->toContain(':time')
            ->not->toContain(':date')
            ->not->toContain(':days')
            ->not->toContain(':count')
            ->not->toContain('messages.mail.');
    }
    expect($lastDayMail->endsTomorrow)->toBe(0)
        ->and($lastDayMail->subject)->toContain('מסתיימת היום')
        ->and($lastDay)->toContain('מסתיימת היום בשעה 22:00');
});
