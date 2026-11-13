<?php

use App\Listeners\Email\AnnounceFormPublished;
use App\Listeners\Email\AnnounceUserVerified;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\User;
use App\Service\Email\EmailEventBus;
use App\Service\Email\EmailTriggerRegistry;
use Illuminate\Auth\Events\Verified;
use Illuminate\Support\Facades\DB;

/**
 * The milestones that start and end a stuck-user journey.
 *
 * The interesting failure here is not a missing email — it is an email that
 * keeps arriving after the person has already done the thing it is asking for,
 * which is worse than never writing to them at all.
 */
function onboardingAutomation(array $overrides = []): EmailAutomation
{
    return EmailAutomation::create(array_merge([
        'key' => 'test-'.Illuminate\Support\Str::random(8),
        'name' => 'First form nudge',
        'trigger_event' => 'user.email_verified',
        'status' => EmailAutomation::STATUS_ACTIVE,
        'exit_events' => ['form.published'],
    ], $overrides));
}

it('exposes the new milestones as triggers', function (string $key, string $subject) {
    expect(EmailTriggerRegistry::exists($key))->toBeTrue();
    expect(EmailTriggerRegistry::subjectFor($key))->toBe($subject);
})->with([
    ['user.email_verified', 'user'],
    ['form.published', 'form'],
]);

it('announces verification once, however many times it is told', function () {
    $user = User::factory()->create(['email_verified_at' => null]);

    $user->forceFill(['email_verified_at' => now()])->save();

    expect(AnnounceUserVerified::announce($user))->toBeTrue();

    // A retried queue job, or the sweep arriving behind the listener. Neither
    // may open a second journey for the same person.
    expect(AnnounceUserVerified::announce($user))->toBeFalse();

    expect(DB::table('user_email_events')
        ->where('user_id', $user->id)
        ->where('event_key', 'user.email_verified')
        ->count())->toBe(1);
});

it('does not announce verification for accounts that were already verified', function () {
    // The migration backfills everyone verified before the feature existed. If
    // it did not, switching this on would nudge the entire dormant user base at
    // once about a form they decided not to build a year ago.
    $existing = User::factory()->create(['email_verified_at' => now()->subYear()]);

    DB::table('user_email_events')->insert([
        'user_id' => $existing->id,
        'event_key' => 'user.email_verified',
        'processed_at' => now(),
        'created_at' => now(),
        'updated_at' => now(),
    ]);

    expect(AnnounceUserVerified::announce($existing))->toBeFalse();
});

it('fires the announcement from the framework verification event', function () {
    $user = User::factory()->create(['email_verified_at' => now()]);

    event(new Verified($user));

    expect(DB::table('user_email_events')
        ->where('user_id', $user->id)
        ->where('event_key', 'user.email_verified')
        ->whereNotNull('processed_at')
        ->exists())->toBeTrue();
});

it('announces publication only when a draft actually goes public', function () {
    $user = User::factory()->create(['email_verified_at' => now()]);
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace, ['visibility' => 'draft', 'published_at' => null]);

    $announced = fn () => DB::table('form_email_events')
        ->where('form_id', $form->id)
        ->where('event_key', 'form.published')
        ->exists();

    // Editing a draft is not a milestone. Autosave does this constantly.
    $form->forceFill(['title' => 'Renamed while still a draft'])->save();
    expect($announced())->toBeFalse();

    $form->forceFill(['visibility' => 'public', 'published_at' => now()])->save();
    expect($announced())->toBeTrue();
});

it('does not announce publication twice for a republished form', function () {
    $user = User::factory()->create(['email_verified_at' => now()]);
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace, ['visibility' => 'draft', 'published_at' => null]);

    $form->forceFill(['visibility' => 'public', 'published_at' => now()])->save();

    // Closing a form and reopening it is a normal thing to do — seasonal
    // signups, event registration. It is not a new milestone, and it must not
    // restart a journey the person already finished.
    $form->forceFill(['visibility' => 'closed'])->save();
    $form->forceFill(['visibility' => 'public'])->save();

    expect(DB::table('form_email_events')
        ->where('form_id', $form->id)
        ->where('event_key', 'form.published')
        ->count())->toBe(1);

    expect(AnnounceFormPublished::announce($form))->toBeFalse();
});

it('closes a user-scoped journey when that user publishes a form', function () {
    // The bug this exists to prevent: `form.published` carries a Form, the
    // journey is scoped to a User, an exact subject match never fires, and the
    // person keeps being asked to build the form they just built.
    $automation = onboardingAutomation();
    $user = User::factory()->create(['email_verified_at' => now()]);
    $workspace = createUserWorkspace($user);

    $run = EmailAutomationRun::create([
        'email_automation_id' => $automation->id,
        'user_id' => $user->id,
        'subject_type' => $user->getMorphClass(),
        'subject_id' => $user->id,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'dedupe_key' => 'test-'.$user->id,
        'next_run_at' => now()->addDay(),
    ]);

    $form = createForm($user, $workspace, ['visibility' => 'public', 'published_at' => now()]);

    app(EmailEventBus::class)->dispatch('form.published', $form);

    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_EXITED);
});

it('does not close another person\'s journey', function () {
    $automation = onboardingAutomation();

    $stuck = User::factory()->create(['email_verified_at' => now()]);
    $busy = User::factory()->create(['email_verified_at' => now()]);
    $busyWorkspace = createUserWorkspace($busy);

    $run = EmailAutomationRun::create([
        'email_automation_id' => $automation->id,
        'user_id' => $stuck->id,
        'subject_type' => $stuck->getMorphClass(),
        'subject_id' => $stuck->id,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'dedupe_key' => 'test-'.$stuck->id,
        'next_run_at' => now()->addDay(),
    ]);

    $form = createForm($busy, $busyWorkspace, ['visibility' => 'public', 'published_at' => now()]);

    app(EmailEventBus::class)->dispatch('form.published', $form);

    // Widening the match to "the form's owner" must not widen it to everyone.
    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE);
});

it('still requires an exact form for form-scoped journeys', function () {
    $automation = onboardingAutomation([
        'name' => 'Form response nudge',
        'trigger_event' => 'form.published',
        'exit_events' => ['form.first_submission'],
    ]);

    $user = User::factory()->create(['email_verified_at' => now()]);
    $workspace = createUserWorkspace($user);
    $quiet = createForm($user, $workspace, ['visibility' => 'public', 'published_at' => now()]);
    $busy = createForm($user, $workspace, ['visibility' => 'public', 'published_at' => now()]);

    $run = EmailAutomationRun::create([
        'email_automation_id' => $automation->id,
        'user_id' => $user->id,
        'subject_type' => $quiet->getMorphClass(),
        'subject_id' => $quiet->id,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'dedupe_key' => 'test-form-'.$quiet->id,
        'next_run_at' => now()->addDay(),
    ]);

    app(EmailEventBus::class)->dispatch('form.first_submission', $busy);

    // One form getting a response says nothing about the other one, even
    // though the same person owns both.
    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE);
});
