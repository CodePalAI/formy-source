<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailJourneyEvent;
use App\Models\Email\EmailRecoveryContact;
use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Support\Carbon;
use App\Service\Auth\EmailVerificationSender;
use App\Models\EmailVerificationEvent;
use App\Service\Email\Recovery\RecoveryContactCoordinator;
use App\Service\Email\Recovery\RecoveryDecision;
use App\Service\Email\Recovery\RecoveryGate;
use App\Service\Email\Recovery\RecoveryPurpose;

/**
 * The gate is asked, at the last possible moment, whether a person should get
 * the nudge that was scheduled for them days ago.
 *
 * Almost every test below is about the difference between "not now" and "never
 * again". Getting that wrong in one direction means emailing somebody about a
 * form they already built; in the other it means quietly abandoning the person
 * the feature exists for.
 */
beforeEach(function () {
    config()->set('email.recovery.enabled', true);
    config()->set('email.recovery.onboarding_window_days', 14);
    config()->set('email.recovery.inactivity_grace_minutes', 3);
    config()->set('email.recovery.manual_hold_hours', 24);

    // Everyone in these tests is inside the cohort unless a test says otherwise.
    config()->set('email.recovery.cohort_start', now()->subYear()->toIso8601String());
});

function gateUser(array $attributes = []): User
{
    return User::factory()->create(array_merge([
        'email_verified_at' => null,
        'created_at' => now()->subDay(),
        'last_seen_at' => now()->subDay(),
        'last_present_at' => now()->subDay(),
    ], $attributes));
}

function gateDecision(User $user, ?RecoveryPurpose $purpose = null): RecoveryDecision
{
    return app(RecoveryGate::class)->decide($user, $purpose ?? RecoveryPurpose::VerifyEmail);
}

it('sends to somebody who is genuinely stuck', function () {
    expect(gateDecision(gateUser())->decision)->toBe(RecoveryDecision::SEND);
});

it('numbers the messages in a sequence', function () {
    $user = gateUser();
    $coordinator = app(RecoveryContactCoordinator::class);

    // Ceilings out of the way; this test is about the sequence, and the daily
    // ceiling would otherwise answer first and hide it.
    config()->set('email.recovery.max_per_day', 5);
    config()->set('email.recovery.manual_hold_hours', 0);

    expect(gateDecision($user)->ordinal)->toBe(1);

    $coordinator->reserve($user, RecoveryPurpose::VerifyEmail, EmailRecoveryContact::CHANNEL_AUTOMATIC);

    expect(gateDecision($user)->ordinal)->toBe(2);
});

it('stops for good once the sequence is spent', function () {
    $user = gateUser();
    $coordinator = app(RecoveryContactCoordinator::class);

    config()->set('email.recovery.max_per_day', 5);
    config()->set('email.recovery.manual_hold_hours', 0);

    $coordinator->reserve($user, RecoveryPurpose::VerifyEmail, EmailRecoveryContact::CHANNEL_AUTOMATIC);
    $coordinator->reserve($user, RecoveryPurpose::VerifyEmail, EmailRecoveryContact::CHANNEL_MANUAL);

    $decision = gateDecision($user);

    expect($decision->decision)->toBe(RecoveryDecision::EXIT);
    expect($decision->reason)->toBe(RecoveryDecision::REASON_ALLOWANCE_EXHAUSTED);
});

it('stops when they have done the thing', function () {
    // Verified between the run being scheduled and this moment. The entire
    // point of re-checking is to catch exactly this.
    $user = gateUser(['email_verified_at' => now()]);

    $decision = gateDecision($user);

    expect($decision->decision)->toBe(RecoveryDecision::EXIT);
    expect($decision->reason)->toBe(RecoveryDecision::REASON_STAGE_ADVANCED);
});

it('waits rather than gives up while they are using the product', function () {
    $user = gateUser(['last_present_at' => now()->subMinute()]);

    $decision = gateDecision($user);

    // The distinction that matters: they are still stuck, so this is "not now",
    // not "never". A terminating condition here would drop them permanently
    // for the crime of being online.
    expect($decision->decision)->toBe(RecoveryDecision::DEFER);
    expect($decision->reason)->toBe(RecoveryDecision::REASON_USER_ACTIVE);
    expect($decision->nextEligibleAt)->not->toBeNull();
});

it('stands down after a human has written to them', function () {
    $user = gateUser();

    app(RecoveryContactCoordinator::class)->reserve(
        $user,
        RecoveryPurpose::CreateForm,
        EmailRecoveryContact::CHANNEL_MANUAL,
    );

    $decision = gateDecision($user);

    // An admin's real message beats anything the scheduler had queued, even on
    // a different subject. Twenty-four hours of quiet, then normal service.
    expect($decision->decision)->toBe(RecoveryDecision::DEFER);
    expect($decision->reason)->toBe(RecoveryDecision::REASON_MANUAL_HOLD);
});

it('lets the hold expire', function () {
    $user = gateUser();

    $contact = app(RecoveryContactCoordinator::class)->reserve(
        $user,
        RecoveryPurpose::CreateForm,
        EmailRecoveryContact::CHANNEL_MANUAL,
    );
    $contact->forceFill(['created_at' => now()->subDays(2)])->save();

    expect(gateDecision($user)->decision)->toBe(RecoveryDecision::SEND);
});

it('respects the daily ceiling without abandoning them', function () {
    $user = gateUser();
    config()->set('email.recovery.max_per_day', 1);
    config()->set('email.recovery.manual_hold_hours', 0);

    app(RecoveryContactCoordinator::class)->reserve(
        $user,
        RecoveryPurpose::CreateForm,
        EmailRecoveryContact::CHANNEL_AUTOMATIC,
    );

    $decision = gateDecision($user);

    expect($decision->decision)->toBe(RecoveryDecision::DEFER);
    expect($decision->reason)->toBe(RecoveryDecision::REASON_CONTACT_LIMIT);
});

it('gives up on somebody who signed up a month ago', function () {
    $user = gateUser(['created_at' => now()->subMonth()]);

    $decision = gateDecision($user);

    // Not a failure of the feature. Somebody who has not come back in a month
    // has decided, and continuing to remind them is how a helpful product
    // becomes the one people filter to spam.
    expect($decision->decision)->toBe(RecoveryDecision::EXIT);
    expect($decision->reason)->toBe(RecoveryDecision::REASON_WINDOW_EXPIRED);
});

it('never touches anybody who registered before the cutover', function () {
    config()->set('email.recovery.cohort_start', now()->subHour()->toIso8601String());

    $decision = gateDecision(gateUser(['created_at' => now()->subDay()]));

    expect($decision->decision)->toBe(RecoveryDecision::EXIT);
    expect($decision->reason)->toBe(RecoveryDecision::REASON_OUTSIDE_COHORT);
});

it('holds rather than closes runs while the feature is switched off', function () {
    config()->set('email.recovery.enabled', false);

    $decision = gateDecision(gateUser());

    // Switching it back on must not mean starting everyone from nothing.
    expect($decision->decision)->toBe(RecoveryDecision::DEFER);
    expect($decision->reason)->toBe(RecoveryDecision::REASON_RECOVERY_DISABLED);
});

it('stops for a user an operator has paused', function () {
    $user = gateUser(['email_recovery_paused_at' => now(), 'email_recovery_paused_reason' => 'Spoke on the phone']);

    expect(gateDecision($user)->reason)->toBe(RecoveryDecision::REASON_USER_PAUSED);
});

it('writes down why it held back, but not that it sent', function () {
    $user = gateUser(['last_present_at' => now()->subMinute()]);

    gateDecision($user);

    $event = EmailJourneyEvent::query()->where('user_id', $user->id)->latest('id')->first();

    // The reason is the product here. "We did not email them because they were
    // in the editor" is the answer an operator needs when a customer says they
    // heard nothing.
    expect($event)->not->toBeNull();
    expect($event->decision)->toBe(RecoveryDecision::DEFER);
    expect($event->reason)->toBe(RecoveryDecision::REASON_USER_ACTIVE);

    // A send is recorded by whoever sends it, with the message id attached.
    $active = gateUser();
    gateDecision($active);
    expect(EmailJourneyEvent::query()->where('user_id', $active->id)->exists())->toBeFalse();
});

it('collapses a repeated hold instead of writing it down a hundred times', function () {
    $user = gateUser(['last_present_at' => now()->subMinute()]);

    $automation = EmailAutomation::create([
        'key' => 'recovery-collapse-test',
        'name' => 'Verify nudge',
        'trigger_event' => 'user.registered',
        'status' => EmailAutomation::STATUS_ACTIVE,
        'recovery_purpose' => RecoveryPurpose::VerifyEmail->value,
    ]);

    $run = EmailAutomationRun::create([
        'email_automation_id' => $automation->id,
        'user_id' => $user->id,
        'subject_type' => $user->getMorphClass(),
        'subject_id' => $user->id,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'dedupe_key' => 'collapse-'.$user->id,
        'next_run_at' => now(),
    ]);

    $gate = app(RecoveryGate::class);
    $gate->decide($user, RecoveryPurpose::VerifyEmail, $run);
    $gate->decide($user, RecoveryPurpose::VerifyEmail, $run);
    $gate->decide($user, RecoveryPurpose::VerifyEmail, $run);

    $events = EmailJourneyEvent::query()->where('user_id', $user->id)->get();

    // A five-minute retry loop over a working day is a hundred rows saying the
    // same thing, which buries the one row that matters.
    expect($events)->toHaveCount(1);
    expect($events->first()->repeat_count)->toBe(3);
});

/**
 * The app can also send a verification link, and now does so from every screen
 * in form creation. Two systems mailing the same person about the same thing a
 * minute apart is the most visible way for this to look unmanaged.
 */
function requestedVerification(User $user, string $source, ?Carbon $at = null): void
{
    EmailVerificationEvent::query()->create([
        'user_id' => $user->getKey(),
        'attempt_id' => Str::uuid()->toString(),
        'event_type' => EmailVerificationEvent::REQUESTED,
        'source' => $source,
        'send_count' => 1,
        'occurred_at' => $at ?? now(),
    ]);
}

it('stays quiet after somebody asks for a fresh link themselves', function () {
    $user = gateUser();
    requestedVerification($user, EmailVerificationSender::SOURCE_FORM_CREATION, now()->subMinutes(2));

    $decision = gateDecision($user);

    expect($decision->decision)->toBe(RecoveryDecision::DEFER)
        ->and($decision->reason)->toBe(RecoveryDecision::REASON_RECENT_VERIFICATION_RESEND);
});

it('does not let the signup email postpone the reminder it is measured from', function () {
    $user = gateUser();

    // The link everybody gets at registration. Counting this would silently
    // add the grace period to every first reminder -- the exact timing that
    // was agreed, undone by a guard meant for something else.
    requestedVerification($user, EmailVerificationSender::SOURCE_REGISTRATION, now()->subMinutes(2));

    expect(gateDecision($user)->decision)->toBe(RecoveryDecision::SEND);
});

it('speaks up once the fresh link has had time to work', function () {
    $user = gateUser();
    requestedVerification($user, EmailVerificationSender::SOURCE_DASHBOARD, now()->subMinutes(45));

    expect(gateDecision($user)->decision)->toBe(RecoveryDecision::SEND);
});

it('does not hold a form reminder because of a verification link', function () {
    $user = gateUser(['email_verified_at' => now()->subHour()]);
    requestedVerification($user, EmailVerificationSender::SOURCE_DASHBOARD, now()->subMinute());

    // Different subject entirely. The quiet period is about not saying the
    // same thing twice, not about muting the person.
    expect(gateDecision($user, RecoveryPurpose::CreateForm)->reason)
        ->not->toBe(RecoveryDecision::REASON_RECENT_VERIFICATION_RESEND);
});
