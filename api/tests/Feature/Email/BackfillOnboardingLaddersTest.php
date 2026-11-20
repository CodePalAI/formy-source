<?php

namespace Tests\Feature\Email;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\User;

/**
 * The backfill exists to reach people the live window can never reach, which
 * makes it the one command here that acts on a real backlog of real strangers.
 * These tests pin the properties that make that defensible: it reports before
 * it acts, it refuses to enrol into a journey that would fail, it never
 * enrols the same person twice, and it honours its own batch size.
 */
function ladder(string $key, array $templateKeys, string $status = EmailAutomation::STATUS_ACTIVE): EmailAutomation
{
    $automation = EmailAutomation::factory()->create([
        'key' => $key,
        'trigger_event' => $key === 'onboarding.verify-nudge' ? 'user.email_unverified' : 'user.no_form_created',
        'status' => $status,
    ]);

    $position = 0;

    foreach ($templateKeys as $templateKey) {
        EmailAutomationStep::factory()->create([
            'email_automation_id' => $automation->id,
            'position' => $position++,
            'type' => EmailAutomationStep::TYPE_SEND,
            'template_key' => $templateKey,
        ]);
    }

    return $automation;
}

function template(string $key, string $status = EmailTemplate::STATUS_ACTIVE): EmailTemplate
{
    return EmailTemplate::factory()->create([
        'key' => $key,
        'category' => str_starts_with($key, 'transactional.')
            ? EmailMessage::CATEGORY_TRANSACTIONAL
            : EmailMessage::CATEGORY_LIFECYCLE,
        'status' => $status,
    ]);
}

function unverifiedUser(array $overrides = []): User
{
    return User::factory()->create([
        'email_verified_at' => null,
        'created_at' => now()->subDays(30),
        ...$overrides,
    ]);
}

beforeEach(function () {
    template('transactional.verify-nudge');
    ladder('onboarding.verify-nudge', ['transactional.verify-nudge']);
});

it('enrols nobody without --commit', function () {
    unverifiedUser();

    $this->artisan('formy:email:backfill-onboarding', ['--cohort' => 'unverified'])
        ->assertSuccessful();

    expect(EmailAutomationRun::query()->count())->toBe(0);
});

it('enrols the cohort once committed', function () {
    $user = unverifiedUser();

    $this->artisan('formy:email:backfill-onboarding', ['--cohort' => 'unverified', '--commit' => true])
        ->assertSuccessful();

    expect(EmailAutomationRun::query()->where('user_id', $user->id)->count())->toBe(1);
});

it('claims the one-hour window so the live path does not reconsider the same person', function () {
    $user = unverifiedUser(['activation_1h_checked_at' => null]);

    $this->artisan('formy:email:backfill-onboarding', ['--cohort' => 'unverified', '--commit' => true]);

    expect($user->fresh()->activation_1h_checked_at)->not->toBeNull();
});

it('refuses to enrol into a ladder whose template is not active', function () {
    EmailTemplate::query()->where('key', 'transactional.verify-nudge')
        ->update(['status' => EmailTemplate::STATUS_DRAFT]);

    unverifiedUser();

    $this->artisan('formy:email:backfill-onboarding', ['--cohort' => 'unverified', '--commit' => true])
        ->assertSuccessful();

    // The whole point: a draft template would fail every run it reached, so
    // nobody is enrolled at all rather than a hundred people being burnt.
    expect(EmailAutomationRun::query()->count())->toBe(0);
});

it('never enrols the same person twice', function () {
    $user = unverifiedUser();

    $this->artisan('formy:email:backfill-onboarding', ['--cohort' => 'unverified', '--commit' => true]);
    $this->artisan('formy:email:backfill-onboarding', ['--cohort' => 'unverified', '--commit' => true]);

    expect(EmailAutomationRun::query()->where('user_id', $user->id)->count())->toBe(1);
});

it('skips blocked accounts', function () {
    unverifiedUser(['blocked_at' => now()]);

    $this->artisan('formy:email:backfill-onboarding', ['--cohort' => 'unverified', '--commit' => true]);

    expect(EmailAutomationRun::query()->count())->toBe(0);
});

it('ignores accounts older than the registration bound', function () {
    unverifiedUser(['created_at' => now()->subDays(400)]);

    $this->artisan('formy:email:backfill-onboarding', [
        '--cohort' => 'unverified',
        '--commit' => true,
        '--registered-within-days' => 365,
    ]);

    expect(EmailAutomationRun::query()->count())->toBe(0);
});

it('honours the batch limit', function () {
    unverifiedUser(['created_at' => now()->subDays(3)]);
    unverifiedUser(['created_at' => now()->subDays(4)]);
    unverifiedUser(['created_at' => now()->subDays(5)]);

    $this->artisan('formy:email:backfill-onboarding', [
        '--cohort' => 'unverified',
        '--commit' => true,
        '--limit' => 2,
    ]);

    expect(EmailAutomationRun::query()->count())->toBe(2);
});

it('takes the newest registrations first', function () {
    $recent = unverifiedUser(['created_at' => now()->subDays(2)]);
    unverifiedUser(['created_at' => now()->subDays(200)]);

    $this->artisan('formy:email:backfill-onboarding', [
        '--cohort' => 'unverified',
        '--commit' => true,
        '--limit' => 1,
    ]);

    expect(EmailAutomationRun::query()->value('user_id'))->toBe($recent->id);
});

it('leaves a verified form-less user to the no-forms ladder, not the verify one', function () {
    template('lifecycle.no-form-nudge');
    ladder('onboarding.no-form-nudge', ['lifecycle.no-form-nudge']);

    $user = User::factory()->create([
        'email_verified_at' => now()->subDays(20),
        'created_at' => now()->subDays(20),
    ]);

    $this->artisan('formy:email:backfill-onboarding', ['--cohort' => 'all', '--commit' => true]);

    $run = EmailAutomationRun::query()->where('user_id', $user->id)->sole();

    expect($run->email_automation_id)
        ->toBe(EmailAutomation::query()->where('key', 'onboarding.no-form-nudge')->value('id'));
});

it('rejects an unknown cohort rather than guessing', function () {
    $this->artisan('formy:email:backfill-onboarding', ['--cohort' => 'everyone'])
        ->assertFailed();
});
