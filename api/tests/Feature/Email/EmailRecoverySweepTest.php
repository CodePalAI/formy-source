<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailRecoveryContact;
use App\Models\User;
use App\Service\Email\EmailEventBus;
use App\Service\Email\Recovery\RecoveryContactCoordinator;
use App\Service\Email\Recovery\RecoveryPurpose;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;

/**
 * The handover between the old activation sweeps and recovery.
 *
 * These two systems answer the same question — "has this person got stuck?" —
 * and the cost of getting the boundary wrong is not subtle. Both running means
 * two emails about one problem; neither running means the feature that exists
 * to catch stuck users silently catches none of them.
 */
beforeEach(function () {
    Mail::fake();

    config()->set([
        'email.recovery.enabled' => true,
        'email.recovery.cohort_start' => now()->subDays(30)->toIso8601String(),
        'email.recovery.onboarding_window_days' => 14,
        'email.recovery.verification_delay_minutes' => 5,
        'email.automations.enabled' => true,
    ]);
});

function unverifiedSince(int $minutes): User
{
    return User::factory()->create([
        'email_verified_at' => null,
        'created_at' => now()->subMinutes($minutes),
    ]);
}

/**
 * Somebody the old sweep genuinely wants to nudge: verified, so the
 * verification question is settled, and with nothing built yet.
 *
 * The cohort tests below need a user the legacy command would otherwise act
 * on, so that "it did nothing" is evidence about the cohort rather than about
 * the user being uninteresting.
 */
function verifiedWithoutFormSince(int $minutes): User
{
    return User::factory()->create([
        'email_verified_at' => now()->subMinutes($minutes),
        'created_at' => now()->subMinutes($minutes),
    ]);
}

function enrolmentsFor(User $user, string $eventKey): int
{
    return DB::table('user_email_events')
        ->where('user_id', $user->id)
        ->where('event_key', $eventKey)
        ->whereNotNull('processed_at')
        ->count();
}

it('enrols somebody who registered and never confirmed', function () {
    $user = unverifiedSince(10);

    $this->artisan('formy:email:reconcile-recovery')->assertSuccessful();

    expect(enrolmentsFor($user, 'user.email_unverified'))->toBe(1);
});

it('leaves a brand new registration alone', function () {
    $user = unverifiedSince(1);

    $this->artisan('formy:email:reconcile-recovery')->assertSuccessful();

    expect(enrolmentsFor($user, 'user.email_unverified'))->toBe(0);
});

it('enrols each person once, however often it runs', function () {
    $user = unverifiedSince(10);

    $this->artisan('formy:email:reconcile-recovery')->assertSuccessful();
    $this->artisan('formy:email:reconcile-recovery')->assertSuccessful();
    $this->artisan('formy:email:reconcile-recovery')->assertSuccessful();

    expect(enrolmentsFor($user, 'user.email_unverified'))->toBe(1);
});

it('does not release a backlog after a long outage', function () {
    // Registered a month ago and never came back. The reminder stopped being
    // help long before the scheduler came back up.
    $stale = User::factory()->create([
        'email_verified_at' => null,
        'created_at' => now()->subMonth(),
    ]);

    $this->artisan('formy:email:reconcile-recovery')->assertSuccessful();

    expect(enrolmentsFor($stale, 'user.email_unverified'))->toBe(0);
});

it('ignores anybody who registered before the cutover', function () {
    config()->set('email.recovery.cohort_start', now()->subHour()->toIso8601String());

    $before = unverifiedSince(120);
    $after = unverifiedSince(10);

    $this->artisan('formy:email:reconcile-recovery')->assertSuccessful();

    expect(enrolmentsFor($before, 'user.email_unverified'))->toBe(0)
        ->and(enrolmentsFor($after, 'user.email_unverified'))->toBe(1);
});

it('announces a social signup whose verification nothing reported', function () {
    $user = User::factory()->create([
        'email_verified_at' => now()->subMinutes(10),
        'created_at' => now()->subMinutes(10),
    ]);

    // The migration backfills every already-verified account; a signup that
    // happens after it does not get one, which is the case under test.
    DB::table('user_email_events')->where('user_id', $user->id)->delete();

    $this->artisan('formy:email:reconcile-recovery')->assertSuccessful();

    expect(enrolmentsFor($user, 'user.email_verified'))->toBe(1);
});

it('does nothing at all while the feature is switched off', function () {
    config()->set('email.recovery.enabled', false);

    $user = unverifiedSince(10);

    $this->artisan('formy:email:reconcile-recovery')->assertSuccessful();

    expect(enrolmentsFor($user, 'user.email_unverified'))->toBe(0);
});

it('still reclaims an abandoned slot after the feature is switched off', function () {
    $user = unverifiedSince(10);

    // A slot taken by a send that never finished — a worker killed mid-flight,
    // or the feature switched off between the reservation and the send.
    $contact = app(RecoveryContactCoordinator::class)->reserve(
        $user,
        RecoveryPurpose::VerifyEmail,
        EmailRecoveryContact::CHANNEL_AUTOMATIC,
    );

    $contact->forceFill(['reserved_at' => now()->subHour()])->save();

    config()->set('email.recovery.enabled', false);

    $this->artisan('formy:email:reconcile-recovery')->assertSuccessful();

    expect(EmailRecoveryContact::find($contact->id))->toBeNull();
});

it('stands the old activation sweep down for a cohort member', function () {
    $user = verifiedWithoutFormSince(90);

    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();

    // The window was evaluated — the user is not left queued for a decision
    // that has already been made — but the old journey did not open.
    expect($user->fresh()->activation_1h_checked_at)->not->toBeNull()
        ->and(EmailAutomationRun::query()->count())->toBe(0);
});

it('leaves the old activation sweep in charge outside the cohort', function () {
    config()->set('email.recovery.cohort_start', now()->subMinutes(30)->toIso8601String());

    $automation = EmailAutomation::factory()->create([
        'key' => 'legacy.no-form',
        'trigger_event' => 'user.no_form_created',
        'status' => EmailAutomation::STATUS_ACTIVE,
    ]);
    $automation->replaceSteps([['position' => 1, 'type' => 'exit']]);

    $user = verifiedWithoutFormSince(90);

    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();

    expect(EmailAutomationRun::query()->where('user_id', $user->id)->count())->toBe(1);
});

it('stands the old no-response sweep down for a cohort member', function () {
    $user = User::factory()->create([
        'email_verified_at' => now()->subDays(3),
        'created_at' => now()->subDays(3),
    ]);
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace, ['visibility' => 'public']);
    // Test the handoff inside the sweep window, not on its moving three-day cutoff.
    $form->forceFill([
        'created_at' => now()->subDays(2)->subHour(),
        'published_at' => now()->subDays(2)->subHour(),
    ])->save();

    $this->travel(1)->seconds();
    $this->artisan('formy:send-form-no-responses-webhooks')->assertSuccessful();

    expect($form->fresh()->no_responses_2d_checked_at)->not->toBeNull()
        ->and(EmailAutomationRun::query()
            ->whereHas('automation', fn ($query) => $query->where('trigger_event', 'form.no_responses'))
            ->count())->toBe(0);
});

it('stands the day-one form celebration down for a cohort member', function () {
    $automation = EmailAutomation::factory()->create([
        'key' => 'legacy.first-form',
        'trigger_event' => 'user.activated',
        'status' => EmailAutomation::STATUS_ACTIVE,
    ]);
    $automation->replaceSteps([['position' => 1, 'type' => 'exit']]);

    $user = User::factory()->create([
        'email_verified_at' => now()->subDays(2),
        'created_at' => now()->subDays(2),
    ]);
    $workspace = createUserWorkspace($user);
    createForm($user, $workspace);

    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();

    // Same shape as the 1h window above: the window was evaluated, so nobody
    // is left queued for a decision already made, and no legacy journey opened.
    // The automation above has to exist for that second clause to mean
    // anything — without something listening, "no run" is true no matter what
    // this command decides.
    expect($user->fresh()->activation_1d_checked_at)->not->toBeNull()
        ->and(EmailAutomationRun::query()->where('email_automation_id', $automation->id)->count())
        ->toBe(0);
});

it('leaves the day-one celebration in charge outside the cohort', function () {
    config()->set('email.recovery.cohort_start', now()->subMinutes(30)->toIso8601String());

    $automation = EmailAutomation::factory()->create([
        'key' => 'legacy.first-form',
        'trigger_event' => 'user.activated',
        'status' => EmailAutomation::STATUS_ACTIVE,
    ]);
    $automation->replaceSteps([['position' => 1, 'type' => 'exit']]);

    $user = User::factory()->create([
        'email_verified_at' => now()->subDays(2),
        'created_at' => now()->subDays(2),
    ]);
    $workspace = createUserWorkspace($user);
    createForm($user, $workspace);

    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();

    expect(EmailAutomationRun::query()->where('user_id', $user->id)->count())->toBe(1);
});

it('does not let the day-one sweep close a verification journey that is still needed', function () {
    // The reason the handoff above is a bug fix rather than tidying.
    //
    // `user.activated` is announced by exactly one thing — the day-one sweep —
    // and all it means is "this account has a form". Four journeys list it as
    // an exit event, written against the other meaning of the word: a
    // published form that has actually received a response.
    //
    // Creating a draft is enough to trip it, and publishing is gated on a
    // verified address. So somebody who built something on their first day and
    // still has not confirmed their address had the journey about confirming
    // it closed on their second day — for having done the thing they are still
    // blocked from finishing.
    $recovery = EmailAutomation::factory()->create([
        'key' => 'recovery.verify-email',
        'trigger_event' => 'user.email_unverified',
        'exit_events' => ['user.email_verified', 'user.activated'],
        'status' => EmailAutomation::STATUS_ACTIVE,
    ]);
    $recovery->replaceSteps([['position' => 1, 'type' => 'wait', 'wait_minutes' => 1440]]);

    $user = User::factory()->create([
        'email_verified_at' => null,
        'created_at' => now()->subDays(2),
    ]);
    $workspace = createUserWorkspace($user);
    createForm($user, $workspace);

    app(EmailEventBus::class)->dispatch('user.email_unverified', $user);

    $run = EmailAutomationRun::query()
        ->where('email_automation_id', $recovery->id)
        ->where('user_id', $user->id)
        ->firstOrFail();

    $this->artisan('formy:send-activation-webhooks')->assertSuccessful();

    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE);
});
