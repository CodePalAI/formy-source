<?php

use App\Mail\PlanTrialStartedEmail;
use App\Mail\ProGrantEndedEmail;
use App\Mail\ProGrantExpiringSoonEmail;
use App\Models\Billing\ProGrantOffer;
use App\Models\Email\EmailJourneyEvent;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Email\Recovery\RecoveryDecision;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

/**
 * The trial's reminder and "trial ended" emails keep the send window: no
 * nights, no Shabbat. The grant still ends on time; only the email waits, and
 * it goes once. The dates are November 2026, clear of any festival.
 */
beforeEach(function () {
    config([
        'formy.plan_trial.enabled' => true,
        'formy.plan_trial.tier' => 'basic',
        'formy.plan_trial.days' => 14,
        'formy.plan_trial.start' => 'offer',
        'formy.pricing_enabled' => true,
        'email.send_window.categories' => ['lifecycle', 'marketing'],
        'email.send_window.quiet_start' => 21,
        'email.send_window.quiet_end' => 8,
        'email.send_window.shabbat' => true,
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
function trialWindowAt(string $local): Carbon
{
    $at = Carbon::parse($local, 'Asia/Jerusalem')->utc();
    Carbon::setTestNow($at);

    return $at;
}

function trialWindowOffer(User $user): ProGrantOffer
{
    return ProGrantOffer::where('user_id', $user->id)->where('source', ProGrantOffer::SOURCE_TRIAL)->sole();
}

/** @return Collection<int, EmailJourneyEvent> */
function trialWindowHolds(User $user): Collection
{
    return EmailJourneyEvent::where('user_id', $user->id)
        ->where('reason', RecoveryDecision::REASON_SEND_WINDOW)
        ->orderBy('id')
        ->get();
}

it('holds the trial reminder through the night and sends it once in the morning', function () {
    trialWindowAt('2026-11-11 12:00'); // Wednesday
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [['id' => 'sig_1', 'name' => 'חתימה', 'type' => 'signature', 'required' => true, 'hidden' => false]]]);
    $this->postJson('/plan-trial/start', ['surface' => 'share_page', 'form_id' => $form->id])->assertCreated();

    // Sunday night, inside the reminder's three days.
    trialWindowAt('2026-11-22 22:00');
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    Mail::assertNotSent(ProGrantExpiringSoonEmail::class);
    $offer = trialWindowOffer($user);
    expect($offer->reminder_sent_at)->toBeNull()
        ->and($offer->reminder_held_until->equalTo(Carbon::parse('2026-11-23 08:00', 'Asia/Jerusalem')))->toBeTrue();

    // Later in the night: still waiting, and the journey says so once, not hourly.
    trialWindowAt('2026-11-23 03:00');
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    Mail::assertNotSent(ProGrantExpiringSoonEmail::class);

    $holds = trialWindowHolds($user);
    expect($holds)->toHaveCount(1)
        ->and($holds->first()->decision)->toBe(RecoveryDecision::DEFER)
        ->and($holds->first()->context['detail'])->toBe('quiet_hours')
        ->and($holds->first()->context['template_key'])->toBe('system.pro-grant-expiring-soon-email')
        ->and((int) $holds->first()->context['pro_grant_offer_id'])->toBe($offer->id)
        ->and($holds->first()->next_eligible_at->equalTo($offer->reminder_held_until))->toBeTrue();

    trialWindowAt('2026-11-23 08:00');
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    trialWindowAt('2026-11-23 09:00');
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    Mail::assertSent(ProGrantExpiringSoonEmail::class, 1);
    Mail::assertSent(ProGrantExpiringSoonEmail::class, fn ($mail) => $mail->hasTo($user->email) && $mail->copy === 'plan_trial_expiring_soon');
    expect(trialWindowOffer($user)->reminder_sent_at)->not->toBeNull()
        ->and(trialWindowHolds($user))->toHaveCount(1);
});

it('ends the trial on time and holds only the email until the window opens', function (array $times, string $detail) {
    // Starting the trial is the owner's own click: its receipt goes at once,
    // whatever the hour.
    trialWindowAt($times['start']);
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [['id' => 'sig_1', 'name' => 'חתימה', 'type' => 'signature', 'required' => true, 'hidden' => false]]]);
    $this->postJson('/plan-trial/start', ['surface' => 'share_page', 'form_id' => $form->id])->assertCreated();
    Mail::assertSent(PlanTrialStartedEmail::class, 1);

    for ($i = 0; $i < 4; $i++) {
        FormSubmission::forceCreate(['form_id' => $form->id, 'status' => 'completed', 'is_signed' => true, 'data' => []]);
    }

    trialWindowAt($times['reminder']);
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    Mail::assertSent(ProGrantExpiringSoonEmail::class, 1);

    // Just past the trial's end, with the window closed.
    trialWindowAt($times['end']);
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    $user->flushCache();
    $offer = trialWindowOffer($user);
    expect(User::find($user->id)->plan_tier)->toBe('free')
        ->and($offer->status)->toBe(ProGrantOffer::STATUS_ENDED)
        ->and($offer->ended_email_sent_at)->toBeNull()
        ->and($offer->ended_email_held_until->greaterThan(Carbon::now()))->toBeTrue()
        // The app says so straight away; only the email waits.
        ->and(User::find($user->id)->plan_trial_ended)->not->toBeNull();
    Mail::assertNotSent(ProGrantEndedEmail::class);

    trialWindowAt($times['waiting']);
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    Mail::assertNotSent(ProGrantEndedEmail::class);

    $holds = trialWindowHolds($user);
    expect($holds)->toHaveCount(1)
        ->and($holds->first()->context['detail'])->toBe($detail)
        ->and($holds->first()->context['template_key'])->toBe('system.pro-grant-ended-email');

    trialWindowAt($times['open']);
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    trialWindowAt(Carbon::parse($times['open'], 'Asia/Jerusalem')->addHour()->format('Y-m-d H:i'));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    Mail::assertSent(ProGrantEndedEmail::class, 1);
    Mail::assertSent(ProGrantEndedEmail::class, fn ($mail) => $mail->hasTo($user->email)
        && $mail->copy === 'plan_trial_ended'
        && $mail->trialSummary['signed'] === 4);
    expect(trialWindowOffer($user)->ended_email_sent_at)->not->toBeNull()
        ->and(trialWindowHolds($user))->toHaveCount(1);
})->with([
    'on Shabbat' => [[
        'start' => '2026-11-07 12:00', // Saturday
        'reminder' => '2026-11-18 12:00',
        'end' => '2026-11-21 12:05', // Saturday
        'waiting' => '2026-11-21 15:00',
        'open' => '2026-11-21 19:00', // after nightfall, before quiet hours
    ], 'shabbat'],
    'at night' => [[
        'start' => '2026-11-10 23:00', // Tuesday night
        'reminder' => '2026-11-22 12:00',
        'end' => '2026-11-24 23:05',
        'waiting' => '2026-11-25 03:00',
        'open' => '2026-11-25 09:00',
    ], 'quiet_hours'],
]);

it('drops a held "trial ended" email once the account pays for a plan', function () {
    trialWindowAt('2026-11-07 12:00');
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [['id' => 'sig_1', 'name' => 'חתימה', 'type' => 'signature', 'required' => true, 'hidden' => false]]]);
    $this->postJson('/plan-trial/start', ['surface' => 'share_page', 'form_id' => $form->id])->assertCreated();

    trialWindowAt('2026-11-21 12:05');
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    expect(trialWindowOffer($user)->ended_email_held_until)->not->toBeNull();

    $user->subscriptions()->create(['type' => 'default', 'paddle_id' => 'sub_' . Str::lower(Str::random(26)), 'status' => 'active']);
    $user->flushCache();

    trialWindowAt('2026-11-21 19:00');
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    Mail::assertNotSent(ProGrantEndedEmail::class);
    expect(trialWindowOffer($user)->ended_email_held_until)->toBeNull()
        ->and(trialWindowOffer($user)->ended_email_sent_at)->toBeNull();
});
