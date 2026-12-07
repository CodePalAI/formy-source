<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\User;
use Illuminate\Support\Facades\Http;

/**
 * Replaced NotifyMakeOnUserRegisteredTest.
 *
 * The listener used to POST to a Make.com webhook; it now announces a trigger
 * to the internal engine. What is worth asserting changed accordingly: not the
 * shape of an outbound HTTP request, but that registering a user opens the
 * journey — and that nothing leaves the building.
 */
it('opens the welcome journey when a user is created', function () {
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);

    $user = User::factory()->create(['email' => 'new-user@test.app']);

    $run = EmailAutomationRun::query()->where('email_automation_id', $automation->id)->first();

    expect($run)->not->toBeNull();
    expect($run->user_id)->toBe($user->id);
    expect($run->email)->toBe('new-user@test.app');
});

it('makes no outbound request at all', function () {
    Http::fake();

    EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    User::factory()->create();

    // The whole point of the migration: registration no longer depends on a
    // third party being reachable.
    Http::assertNothingSent();
});

it('does not fail registration when no journey is listening', function () {
    $user = User::factory()->create();

    expect($user->exists)->toBeTrue();
    expect(EmailAutomationRun::query()->count())->toBe(0);
});

it('enrols each new user separately', function () {
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);

    User::factory()->count(3)->create();

    expect(EmailAutomationRun::query()->count())->toBe(3);
});
