<?php

use App\Models\Email\EmailAutomation;
use App\Models\User;
use App\Service\Email\Recovery\RecoveryPolicy;
use Illuminate\Support\Facades\Config;

/**
 * Switching the stuck-user emails on, once, deliberately.
 *
 * The danger this guards is specific and large. Recovery decides "is this
 * person stuck" by reading their account rather than by draining a queue, so
 * the instant it is enabled every abandoned signup in the database looks due
 * at the same moment. Without a cohort line, enabling it on a real database is
 * a mailshot to years of dead accounts, sent in one minute, from an address
 * whose reputation pays for it.
 *
 * So the tests that matter here are mostly about refusing to do things: not
 * turning on by accident, not reaching backwards, and not widening the
 * audience when somebody toggles it off and on again.
 */
beforeEach(function () {
    Config::set('opnform.admin_emails', ['rollout-admin@example.com']);

    config()->set([
        'email.recovery.enabled' => false,
        // Unpinned: these tests are about the marker the command writes, and a
        // pinned value in config would mask whether it was written at all.
        'email.recovery.cohort_start' => null,
        'email.automations.enabled' => true,
        'email.sender_identity' => [
            'name' => 'Formy',
            'address' => 'רחוב הטסט 1, תל אביב',
            'contact' => 'support@formy.test',
        ],
    ]);

    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();
});

function recoveryAutomations()
{
    return EmailAutomation::query()
        ->whereIn('key', ['recovery.verify-email', 'recovery.create-form', 'recovery.first-response']);
}

it('ships inert: importing and bootstrapping do not switch anything on', function () {
    $policy = app(RecoveryPolicy::class);

    expect($policy->enabled())->toBeFalse()
        ->and($policy->cohortStart())->toBeNull()
        ->and(recoveryAutomations()->where('status', EmailAutomation::STATUS_ACTIVE)->count())->toBe(0);
});

it('reports without changing anything when run with no flags', function () {
    $this->artisan('formy:email:recovery')
        ->expectsOutputToContain('Recovery readiness')
        ->expectsOutputToContain('not drawn')
        ->assertSuccessful();

    app(RecoveryPolicy::class)->flush();

    expect(app(RecoveryPolicy::class)->enabled())->toBeFalse()
        ->and(app(RecoveryPolicy::class)->cohortStart())->toBeNull();
});

it('names the legacy journeys it overlaps with instead of silently competing', function () {
    $this->artisan('formy:email:recovery')
        ->expectsOutputToContain('onboarding.verify-nudge')
        ->expectsOutputToContain('onboarding.no-form-nudge')
        ->expectsOutputToContain('engagement.form-no-responses')
        ->assertSuccessful();
});

it('draws the line and resumes the journeys on activation', function () {
    $this->artisan('formy:email:recovery', ['--activate' => true])->assertSuccessful();

    $policy = app(RecoveryPolicy::class);
    $policy->flush();

    expect($policy->enabled())->toBeTrue()
        ->and($policy->cohortStart())->not->toBeNull()
        ->and(recoveryAutomations()->where('status', EmailAutomation::STATUS_ACTIVE)->count())->toBe(3);
});

it('reaches nobody who already existed', function () {
    $old = User::factory()->create(['created_at' => now()->subDays(3)]);

    $this->artisan('formy:email:recovery', ['--activate' => true])->assertSuccessful();

    $policy = app(RecoveryPolicy::class);
    $policy->flush();

    expect($policy->owns($old->created_at))->toBeFalse();

    // Somebody who signs up a minute later is in.
    $new = User::factory()->create(['created_at' => now()->addMinute()]);

    expect($policy->owns($new->created_at))->toBeTrue();
});

it('never moves the line backward, however many times it is run', function () {
    $this->artisan('formy:email:recovery', ['--activate' => true])->assertSuccessful();

    app(RecoveryPolicy::class)->flush();
    $first = app(RecoveryPolicy::class)->cohortStart();

    $this->travel(2)->days();

    $this->artisan('formy:email:recovery', ['--activate' => true])->assertSuccessful();

    app(RecoveryPolicy::class)->flush();

    expect(app(RecoveryPolicy::class)->cohortStart()->toIso8601String())
        ->toBe($first->toIso8601String());
});

it('keeps the line when switched off, so a second activation cannot widen the audience', function () {
    $this->artisan('formy:email:recovery', ['--activate' => true])->assertSuccessful();

    app(RecoveryPolicy::class)->flush();
    $line = app(RecoveryPolicy::class)->cohortStart();

    $this->artisan('formy:email:recovery', ['--disable' => true])->assertSuccessful();
    app(RecoveryPolicy::class)->flush();

    expect(app(RecoveryPolicy::class)->enabled())->toBeFalse()
        ->and(recoveryAutomations()->where('status', EmailAutomation::STATUS_ACTIVE)->count())->toBe(0)
        // The whole point: an account excluded on the first cutover stays
        // excluded on the second.
        ->and(app(RecoveryPolicy::class)->cohortStart()->toIso8601String())
        ->toBe($line->toIso8601String());

    // Someone who registered during the pause is still on the right side of
    // the line and is picked up when it comes back.
    $during = User::factory()->create(['created_at' => now()->addHour()]);

    $this->artisan('formy:email:recovery', ['--activate' => true])->assertSuccessful();
    app(RecoveryPolicy::class)->flush();

    expect(app(RecoveryPolicy::class)->owns($during->created_at))->toBeTrue();
});

it('refuses to activate when a template it needs is not there', function () {
    \App\Models\Email\EmailTemplate::query()
        ->where('key', 'transactional.recovery-verify-email-1')
        ->update(['status' => \App\Models\Email\EmailTemplate::STATUS_DRAFT]);

    $this->artisan('formy:email:recovery', ['--activate' => true])
        ->expectsOutputToContain('Not activating')
        ->assertFailed();

    app(RecoveryPolicy::class)->flush();

    expect(app(RecoveryPolicy::class)->enabled())->toBeFalse()
        ->and(app(RecoveryPolicy::class)->cohortStart())->toBeNull();
});

it('lets an operator override a readiness problem on purpose', function () {
    \App\Models\Email\EmailTemplate::query()
        ->where('key', 'transactional.recovery-verify-email-1')
        ->update(['status' => \App\Models\Email\EmailTemplate::STATUS_DRAFT]);

    $this->artisan('formy:email:recovery', ['--activate' => true, '--force' => true])
        ->assertSuccessful();

    app(RecoveryPolicy::class)->flush();

    expect(app(RecoveryPolicy::class)->enabled())->toBeTrue();
});

it('refuses contradictory instructions', function () {
    $this->artisan('formy:email:recovery', ['--activate' => true, '--disable' => true])
        ->assertFailed();
});
