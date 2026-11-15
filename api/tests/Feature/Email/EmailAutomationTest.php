<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Email\EmailAutomationEngine;
use App\Service\Email\EmailEventBus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;

/**
 * The automation engine is what replaced Make.com, so these tests are mostly
 * about the properties Make.com did not have: an email that is cancelled after
 * it was scheduled, a nudge that re-checks its own premise before sending, and
 * a journey that cannot enrol the same person twice.
 */
beforeEach(function () {
    Mail::fake();
    config()->set('email.automations.enabled', true);
    // The send window is exercised in its own file; here it must never
    // interfere, or every test becomes a test of what day it is.
    config()->set('email.send_window.categories', []);
});

function makeTemplate(string $key = 'lifecycle.test', string $category = 'lifecycle'): EmailTemplate
{
    return EmailTemplate::factory()->create([
        'key' => $key,
        'category' => $category,
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);
}

it('opens a run when a trigger it listens for is announced', function () {
    // The user is created first on purpose: AnnounceUserRegistered announces
    // `user.registered` the moment an account appears, so an automation that
    // already existed would have enrolled them before the explicit dispatch
    // below — and that dispatch would then correctly de-duplicate to zero.
    $user = User::factory()->create();

    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);

    $opened = app(EmailEventBus::class)->dispatch('user.registered', $user);

    expect($opened)->toBe(1);
    expect(EmailAutomationRun::query()->count())->toBe(1);

    $run = EmailAutomationRun::query()->first();
    expect($run->user_id)->toBe($user->id);
    expect($run->email)->toBe($user->email);
    expect($run->status)->toBe(EmailAutomationRun::STATUS_ACTIVE);
});

it('ignores a trigger no automation listens for', function () {
    $user = User::factory()->create();
    EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);

    $opened = app(EmailEventBus::class)->dispatch('form.created', $user);

    expect($opened)->toBe(0);
    expect(EmailAutomationRun::query()->count())->toBe(0);
});

it('does not enrol a draft or paused automation', function (string $status) {
    EmailAutomation::factory()->create([
        'trigger_event' => 'user.registered',
        'status' => $status,
    ]);

    app(EmailEventBus::class)->dispatch('user.registered', User::factory()->create());

    expect(EmailAutomationRun::query()->count())->toBe(0);
})->with([
    'draft' => EmailAutomation::STATUS_DRAFT,
    'paused' => EmailAutomation::STATUS_PAUSED,
]);

it('enrols a shadow automation, because an empty comparison looks like agreement', function () {
    EmailAutomation::factory()->shadow()->create(['trigger_event' => 'user.registered']);

    app(EmailEventBus::class)->dispatch('user.registered', User::factory()->create());

    expect(EmailAutomationRun::query()->count())->toBe(1);
});

it('enrols the same subject only once, however many times the trigger fires', function () {
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);

    $user = User::factory()->create();
    $bus = app(EmailEventBus::class);

    DB::transaction(function () use ($bus, $user) {
        $bus->dispatch('user.registered', $user);
        $bus->dispatch('user.registered', $user);
        $bus->dispatch('user.registered', $user);
        $user->update(['name' => 'Saved after duplicate triggers']);
    });

    expect(EmailAutomationRun::query()->count())->toBe(1)
        ->and($user->fresh()->name)->toBe('Saved after duplicate triggers');
});

it('enrols different subjects separately', function () {
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);

    $bus = app(EmailEventBus::class);
    $bus->dispatch('user.registered', User::factory()->create());
    $bus->dispatch('user.registered', User::factory()->create());

    expect(EmailAutomationRun::query()->count())->toBe(2);
});

it('splits one trigger into separate journeys with filters', function () {
    $day3 = EmailAutomation::factory()->create([
        'trigger_event' => 'subscription.past_due',
        'trigger_filters' => ['stage' => 'day_3'],
    ]);
    EmailAutomationStep::factory()->for($day3, 'automation')->wait(60)->create(['position' => 1]);

    $day7 = EmailAutomation::factory()->create([
        'trigger_event' => 'subscription.past_due',
        'trigger_filters' => ['stage' => 'day_7'],
    ]);
    EmailAutomationStep::factory()->for($day7, 'automation')->wait(60)->create(['position' => 1]);

    $user = User::factory()->create();

    app(EmailEventBus::class)->dispatch('subscription.past_due', $user, ['stage' => 'day_3']);

    expect(EmailAutomationRun::query()->count())->toBe(1);
    expect(EmailAutomationRun::query()->first()->email_automation_id)->toBe($day3->id);
});

it('enrols an unfiltered automation whatever the payload says', function () {
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'subscription.past_due']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);

    app(EmailEventBus::class)->dispatch('subscription.past_due', User::factory()->create(), ['stage' => 'day_7']);

    expect(EmailAutomationRun::query()->count())->toBe(1);
});

it('sends the template when the run reaches a send step', function () {
    $template = makeTemplate();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 1]);

    app(EmailEventBus::class)->dispatch('user.registered', User::factory()->create());

    Mail::assertSentCount(1);
    expect(EmailAutomationRun::query()->first()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED);
});

it('records a ledger row but sends nothing in shadow', function () {
    $template = makeTemplate();
    $automation = EmailAutomation::factory()->shadow()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 1]);

    app(EmailEventBus::class)->dispatch('user.registered', User::factory()->create());

    Mail::assertNothingSent();

    $message = EmailMessage::query()->first();
    expect($message)->not->toBeNull();
    expect($message->status)->toBe(EmailMessage::STATUS_SHADOW);
    expect($message->template_key)->toBe($template->key);
});

it('keeps a waiting shadow run simulated after its journey is promoted', function () {
    $user = User::factory()->create();
    $template = makeTemplate();
    $automation = EmailAutomation::factory()->shadow()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 2]);

    app(EmailEventBus::class)->dispatch('user.registered', $user);
    $shadowRun = EmailAutomationRun::firstOrFail();
    expect($shadowRun->is_shadow)->toBeTrue();

    $automation->update(['status' => EmailAutomation::STATUS_ACTIVE]);
    $this->travel(61)->minutes();
    app(EmailAutomationEngine::class)->tick();

    expect($shadowRun->fresh()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED);
    Mail::assertNothingSent();

    $newUser = User::factory()->create();
    $liveRun = EmailAutomationRun::where('user_id', $newUser->id)->firstOrFail();
    expect($liveRun->is_shadow)->toBeFalse();
    $this->travel(61)->minutes();
    app(EmailAutomationEngine::class)->tick();

    Mail::assertSentCount(1);
});

it('waits rather than sending when the first step is a wait', function () {
    $template = makeTemplate();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 2]);

    app(EmailEventBus::class)->dispatch('user.registered', User::factory()->create());

    Mail::assertNothingSent();

    $run = EmailAutomationRun::query()->first();
    expect($run->status)->toBe(EmailAutomationRun::STATUS_ACTIVE);
    expect($run->next_run_at)->not->toBeNull();
});

it('sends once the wait has elapsed and the tick comes round', function () {
    $template = makeTemplate();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 2]);

    app(EmailEventBus::class)->dispatch('user.registered', User::factory()->create());

    // Not yet.
    app(EmailAutomationEngine::class)->tick();
    Mail::assertNothingSent();

    $this->travel(61)->minutes();
    app(EmailAutomationEngine::class)->tick();

    Mail::assertSentCount(1);
    expect(EmailAutomationRun::query()->first()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED);
});

it('cancels a scheduled nudge when the premise stopped being true', function () {
    $template = makeTemplate();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.email_unverified']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')
        ->send($template->key, ['user.email_still_unverified'])
        ->create(['position' => 2]);

    $user = User::factory()->create(['email_verified_at' => null]);
    app(EmailEventBus::class)->dispatch('user.email_unverified', $user);

    // The thing the email was about happens while the run is waiting. This is
    // the case Make.com cannot express: there, the send was decided at enrolment.
    $user->forceFill(['email_verified_at' => now()])->save();

    $this->travel(61)->minutes();
    app(EmailAutomationEngine::class)->tick();

    Mail::assertNothingSent();

    $run = EmailAutomationRun::query()->first();
    expect($run->status)->toBe(EmailAutomationRun::STATUS_EXITED);
    expect($run->exit_reason)->toContain('condition');
});

it('still sends when the premise held', function () {
    $template = makeTemplate();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.email_unverified']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')
        ->send($template->key, ['user.email_still_unverified'])
        ->create(['position' => 2]);

    app(EmailEventBus::class)->dispatch(
        'user.email_unverified',
        User::factory()->create(['email_verified_at' => null]),
    );

    $this->travel(61)->minutes();
    app(EmailAutomationEngine::class)->tick();

    Mail::assertSentCount(1);
});

it('re-checks a form condition against the database, not the frozen context', function () {
    $template = makeTemplate();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'form.no_responses']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')
        ->send($template->key, ['form.still_has_no_responses'])
        ->create(['position' => 2]);

    $user = User::factory()->create();
    $workspace = \App\Models\Workspace::factory()->create();
    $user->workspaces()->sync([$workspace->id => ['role' => 'admin']]);
    $form = Form::factory()->create([
        'creator_id' => $user->id,
        'workspace_id' => $workspace->id,
        'properties' => [],
    ]);

    app(EmailEventBus::class)->dispatch('form.no_responses', $form);
    expect(EmailAutomationRun::query()->count())->toBe(1);

    $form->submissions()->create(['data' => [], 'status' => 'completed']);

    $this->travel(61)->minutes();
    app(EmailAutomationEngine::class)->tick();

    Mail::assertNothingSent();
    expect(EmailAutomationRun::query()->first()->status)->toBe(EmailAutomationRun::STATUS_EXITED);
});

it('fails a condition closed when nobody knows what it means', function () {
    $template = makeTemplate();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')
        ->send($template->key, ['nobody.wrote.this.one'])
        ->create(['position' => 1]);

    app(EmailEventBus::class)->dispatch('user.registered', User::factory()->create());

    Mail::assertNothingSent();
    expect(EmailAutomationRun::query()->first()->status)->toBe(EmailAutomationRun::STATUS_EXITED);
});

it('stops an in-flight run when an exit event lands', function () {
    $template = makeTemplate();
    $automation = EmailAutomation::factory()->create([
        'trigger_event' => 'subscription.past_due',
        'exit_events' => ['subscription.payment_recovered'],
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60 * 24 * 4)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 2]);

    $user = User::factory()->create();
    $bus = app(EmailEventBus::class);

    $bus->dispatch('subscription.past_due', $user);
    expect(EmailAutomationRun::query()->first()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE);

    // The customer pays on day 4. The day-7 chase must never arrive.
    $bus->dispatch('subscription.payment_recovered', $user);

    $run = EmailAutomationRun::query()->first();
    expect($run->status)->toBe(EmailAutomationRun::STATUS_EXITED);

    $this->travel(5)->days();
    app(EmailAutomationEngine::class)->tick();

    Mail::assertNothingSent();
});

it('exits only the run belonging to the subject that recovered', function () {
    $automation = EmailAutomation::factory()->create([
        'trigger_event' => 'subscription.past_due',
        'exit_events' => ['subscription.payment_recovered'],
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60 * 24)->create(['position' => 1]);

    $paid = User::factory()->create();
    $stillOwing = User::factory()->create();

    $bus = app(EmailEventBus::class);
    $bus->dispatch('subscription.past_due', $paid);
    $bus->dispatch('subscription.past_due', $stillOwing);

    $bus->dispatch('subscription.payment_recovered', $paid);

    expect(EmailAutomationRun::query()->where('user_id', $paid->id)->first()->status)
        ->toBe(EmailAutomationRun::STATUS_EXITED);
    expect(EmailAutomationRun::query()->where('user_id', $stillOwing->id)->first()->status)
        ->toBe(EmailAutomationRun::STATUS_ACTIVE);
});

it('does not send twice when two workers reach the same step at once', function () {
    $template = makeTemplate();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 2]);

    app(EmailEventBus::class)->dispatch('user.registered', User::factory()->create());

    $this->travel(61)->minutes();

    // Two engine instances holding the same stale run, which is what
    // overlapping scheduler ticks actually look like.
    $engine = app(EmailAutomationEngine::class);
    $first = EmailAutomationRun::query()->with('automation.steps')->first();
    $second = EmailAutomationRun::query()->with('automation.steps')->first();

    $engine->advance($first);
    $engine->advance($second);

    Mail::assertSentCount(1);
});

it('fails the run visibly when a send step points at an archived template', function () {
    $template = makeTemplate();
    $template->update(['status' => EmailTemplate::STATUS_ARCHIVED]);

    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 1]);

    app(EmailEventBus::class)->dispatch('user.registered', User::factory()->create());

    Mail::assertNothingSent();

    $run = EmailAutomationRun::query()->first();

    // Not "completed". A journey that sent nothing did not complete, and
    // recording it as though it had is how a broken automation stays broken.
    expect($run->status)->toBe(EmailAutomationRun::STATUS_FAILED)
        ->and($run->exit_reason)->toContain('template_unavailable')
        ->and($run->exit_reason)->toContain($template->key);
});

it('ends the run at an explicit exit step', function () {
    $template = makeTemplate();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->create([
        'position' => 1,
        'type' => EmailAutomationStep::TYPE_EXIT,
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 2]);

    app(EmailEventBus::class)->dispatch('user.registered', User::factory()->create());

    Mail::assertNothingSent();
    expect(EmailAutomationRun::query()->first()->status)->toBe(EmailAutomationRun::STATUS_EXITED);
});

it('leaves a paused automation\'s in-flight runs alone rather than dropping them', function () {
    $template = makeTemplate();
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);
    EmailAutomationStep::factory()->for($automation, 'automation')->send($template->key)->create(['position' => 2]);

    app(EmailEventBus::class)->dispatch('user.registered', User::factory()->create());

    $automation->update(['status' => EmailAutomation::STATUS_PAUSED]);

    $this->travel(61)->minutes();
    app(EmailAutomationEngine::class)->tick();

    Mail::assertNothingSent();
    // Still active: unpausing resumes the journey rather than requiring
    // everyone mid-flight to be re-enrolled.
    expect(EmailAutomationRun::query()->first()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE);

    $automation->update(['status' => EmailAutomation::STATUS_ACTIVE]);
    app(EmailAutomationEngine::class)->tick();

    Mail::assertSentCount(1);
});

it('opens nothing at all when automations are switched off', function () {
    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);

    config()->set('email.automations.enabled', false);

    app(EmailEventBus::class)->dispatch('user.registered', User::factory()->create());

    expect(EmailAutomationRun::query()->count())->toBe(0);
});

it('never lets a broken journey break the thing that triggered it', function () {
    $user = User::factory()->create();

    $automation = EmailAutomation::factory()->create(['trigger_event' => 'user.registered']);
    EmailAutomationStep::factory()->for($automation, 'automation')
        ->send('template.that.does.not.exist')
        ->create(['position' => 1]);

    $opened = app(EmailEventBus::class)->dispatch('user.registered', $user);

    expect($opened)->toBe(1);
});

it('reports coverage only for an automation that will actually send', function () {
    $bus = app(EmailEventBus::class);

    expect($bus->hasActiveAutomationFor('subscription.past_due'))->toBeFalse();

    $shadow = EmailAutomation::factory()->shadow()->create(['trigger_event' => 'subscription.past_due']);
    expect($bus->hasActiveAutomationFor('subscription.past_due'))->toBeFalse();

    $shadow->update(['status' => EmailAutomation::STATUS_ACTIVE]);
    expect($bus->hasActiveAutomationFor('subscription.past_due'))->toBeTrue();
});

/**
 * A per-automation quiet-hours override has to govern *both* halves of the
 * decision: whether to hold the send, and when to try again.
 *
 * Honouring it in only one of the two is worse than ignoring it entirely. If
 * the custom window is narrower than the global one, the engine blocks on the
 * global window but computes a retry time from the custom one — which is
 * "now" — so the run is re-attempted on every scheduler tick, writing a row
 * and a log line each minute, and still does not send until the *global*
 * window opens. The setting is ignored and the system spins.
 */
it('honours a per-automation quiet-hours override when deciding to hold a send', function () {
    config()->set('email.send_window.categories', ['lifecycle']);
    config()->set('email.send_window.shabbat', false);
    config()->set('email.send_window.holidays', false);
    config()->set('email.send_window.quiet_start', 21);
    config()->set('email.send_window.quiet_end', 8);

    // The user exists before the automation does, or AnnounceUserRegistered
    // enrols them automatically and the explicit run below is the second one.
    $user = User::factory()->create();

    $template = makeTemplate();
    $automation = EmailAutomation::factory()->create([
        'trigger_event' => 'user.registered',
        'status' => EmailAutomation::STATUS_ACTIVE,
        // Narrower than the global window: 21:30 is quiet globally, but this
        // journey is explicitly allowed to send until 22:00.
        'quiet_hours' => ['start' => 22, 'end' => 7],
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')
        ->send($template->key)
        ->create(['position' => 1]);

    $run = EmailAutomationRun::factory()->create([
        'email_automation_id' => $automation->id,
        'user_id' => $user->id,
        'email' => $user->email,
        'current_position' => 0,
    ]);

    // A Wednesday, so neither Shabbat nor a festival is in play.
    $this->travelTo(\Illuminate\Support\Carbon::parse('2026-01-07 21:30', 'Asia/Jerusalem'));

    app(EmailAutomationEngine::class)->advance($run->fresh());

    Mail::assertSentCount(1);
    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED);
});

/**
 * The other half of the same rule: a *wider* custom window must actually hold
 * the send back, rather than the global window letting it out early.
 */
it('holds a send that a wider per-automation quiet-hours override forbids', function () {
    config()->set('email.send_window.categories', ['lifecycle']);
    config()->set('email.send_window.shabbat', false);
    config()->set('email.send_window.holidays', false);
    config()->set('email.send_window.quiet_start', 21);
    config()->set('email.send_window.quiet_end', 8);

    $user = User::factory()->create();

    $template = makeTemplate();
    $automation = EmailAutomation::factory()->create([
        'trigger_event' => 'user.registered',
        'status' => EmailAutomation::STATUS_ACTIVE,
        // Wider: this journey goes quiet an hour earlier than the global rule.
        'quiet_hours' => ['start' => 20, 'end' => 8],
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')
        ->send($template->key)
        ->create(['position' => 1]);

    $run = EmailAutomationRun::factory()->create([
        'email_automation_id' => $automation->id,
        'user_id' => $user->id,
        'email' => $user->email,
        'current_position' => 0,
    ]);

    $this->travelTo(\Illuminate\Support\Carbon::parse('2026-01-07 20:30', 'Asia/Jerusalem'));

    app(EmailAutomationEngine::class)->advance($run->fresh());

    Mail::assertNothingSent();

    $run = $run->fresh();
    // Rolled forward to a real future opening, not to "now" — a retry time in
    // the past is what turns a deferral into a spin.
    expect($run->status)->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->and($run->next_run_at)->not->toBeNull()
        ->and($run->next_run_at->greaterThan(now()))->toBeTrue();
});

/**
 * Re-entry is the difference between "we nudged you once" and "we chase every
 * payment failure". Dunning is the case that matters: a card fails, the ladder
 * runs, the customer pays, the run exits — and three months later the card
 * fails again. If the second lapse cannot open a run, nobody is ever told
 * their subscription is past due again, silently.
 */
it('lets a finished run re-enrol under the after_completion policy', function () {
    $user = User::factory()->create();

    $automation = EmailAutomation::factory()->create([
        'trigger_event' => 'user.registered',
        'status' => EmailAutomation::STATUS_ACTIVE,
        'reentry_policy' => EmailAutomation::REENTRY_AFTER_COMPLETION,
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);

    $bus = app(EmailEventBus::class);

    expect($bus->dispatch('user.registered', $user))->toBe(1);
    // Still in the journey, so a repeat trigger must not stack a second run.
    expect($bus->dispatch('user.registered', $user))->toBe(0);
    expect(EmailAutomationRun::query()->count())->toBe(1);

    EmailAutomationRun::query()->first()->update([
        'status' => EmailAutomationRun::STATUS_EXITED,
        'next_run_at' => null,
    ]);

    // The lapse recurs. This is the send Make.com used to make and the one
    // this system exists to keep making.
    expect($bus->dispatch('user.registered', $user))->toBe(1);
    expect(EmailAutomationRun::query()->count())->toBe(2);
    expect(EmailAutomationRun::query()->where('status', EmailAutomationRun::STATUS_ACTIVE)->count())->toBe(1);
});

it('keeps the once policy to exactly one run per subject, ever', function () {
    $user = User::factory()->create();

    $automation = EmailAutomation::factory()->create([
        'trigger_event' => 'user.registered',
        'status' => EmailAutomation::STATUS_ACTIVE,
        'reentry_policy' => EmailAutomation::REENTRY_ONCE,
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);

    $bus = app(EmailEventBus::class);
    expect($bus->dispatch('user.registered', $user))->toBe(1);

    EmailAutomationRun::query()->first()->update([
        'status' => EmailAutomationRun::STATUS_COMPLETED,
        'next_run_at' => null,
    ]);

    // A welcome email is a welcome email. Finishing it does not earn another.
    expect($bus->dispatch('user.registered', $user))->toBe(0);
    expect(EmailAutomationRun::query()->count())->toBe(1);
});

it('separates the after_completion runs of two different subjects', function () {
    $first = User::factory()->create();
    $second = User::factory()->create();

    $automation = EmailAutomation::factory()->create([
        'trigger_event' => 'user.registered',
        'status' => EmailAutomation::STATUS_ACTIVE,
        'reentry_policy' => EmailAutomation::REENTRY_AFTER_COMPLETION,
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')->wait(60)->create(['position' => 1]);

    $bus = app(EmailEventBus::class);
    $bus->dispatch('user.registered', $first);
    $bus->dispatch('user.registered', $second);

    expect(EmailAutomationRun::query()->count())->toBe(2);
    expect(EmailAutomationRun::query()->distinct()->pluck('dedupe_key'))->toHaveCount(2);
});

it('keeps its place when a step is deferred outside the send window', function () {
    $this->travelTo(\Illuminate\Support\Carbon::parse('2026-01-07 21:30', 'Asia/Jerusalem'));

    // A regression test for a silent, total failure of every deferred email.
    //
    // `claimNextStep()` advances the position with a raw UPDATE and then mirrors
    // the new value onto the model. A step that defers itself writes the
    // position back to its own, which Eloquent compared against a stale
    // original of the same number, judged unchanged, and left out of the UPDATE
    // — so the database kept the *claimed* position. The run woke up one step
    // past the email it was only supposed to postpone, and skipped it entirely.
    //
    // Every lifecycle mail held overnight by quiet hours was affected, which is
    // most of them, and nothing about it was visible: the run completed, the
    // funnel counted the step as reached, and no email was ever sent.
    Mail::fake();

    // The file-wide beforeEach disables the window so the other tests do not
    // depend on the day they run. This one is about the window, so it goes back on.
    config()->set('email.send_window.categories', [EmailMessage::CATEGORY_LIFECYCLE]);

    $user = User::factory()->create();

    EmailTemplate::factory()->create([
        'key' => 'lifecycle.deferred-step',
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    $automation = EmailAutomation::factory()->create([
        'key' => 'test.deferred-window',
        'trigger_event' => 'user.registered',
        'status' => EmailAutomation::STATUS_ACTIVE,
        // The frozen clock is inside this quiet period.
        'quiet_hours' => ['enabled' => true, 'start' => 0, 'end' => 23],
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')->create([
        'position' => 1,
        'type' => EmailAutomationStep::TYPE_SEND,
        'template_key' => 'lifecycle.deferred-step',
    ]);

    $run = EmailAutomationRun::factory()->create([
        'email_automation_id' => $automation->id,
        'user_id' => $user->id,
        'email' => $user->email,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'current_position' => 1,
        'next_run_at' => now()->subMinute(),
    ]);

    app(EmailAutomationEngine::class)->tick();

    $run->refresh();

    expect($run->status)->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->and($run->current_position)->toBe(1)
        ->and($run->next_run_at)->not->toBeNull();

    Mail::assertNothingSent();
});

it('sends the deferred step once the window reopens', function () {
    // The other half: holding the position is only correct if the step is
    // actually taken later.
    Mail::fake();

    config()->set('email.send_window.categories', [EmailMessage::CATEGORY_LIFECYCLE]);

    $user = User::factory()->create();

    EmailTemplate::factory()->create([
        'key' => 'lifecycle.reopened-step',
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    $automation = EmailAutomation::factory()->create([
        'key' => 'test.reopened-window',
        'trigger_event' => 'user.registered',
        'status' => EmailAutomation::STATUS_ACTIVE,
        'quiet_hours' => ['enabled' => true, 'start' => 0, 'end' => 23],
    ]);
    EmailAutomationStep::factory()->for($automation, 'automation')->create([
        'position' => 1,
        'type' => EmailAutomationStep::TYPE_SEND,
        'template_key' => 'lifecycle.reopened-step',
    ]);

    $run = EmailAutomationRun::factory()->create([
        'email_automation_id' => $automation->id,
        'user_id' => $user->id,
        'email' => $user->email,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'current_position' => 1,
        'next_run_at' => now()->subMinute(),
    ]);

    app(EmailAutomationEngine::class)->tick();

    // The window opens.
    $automation->update(['quiet_hours' => ['enabled' => false]]);
    config()->set('email.send_window.categories', []);

    // Refreshed first: the deferral wrote a future `next_run_at` that this
    // model has never seen, so assigning a past one to the stale instance would
    // not register as a change and the update would be skipped.
    $run->refresh();
    $run->update(['next_run_at' => now()->subMinute()]);

    app(EmailAutomationEngine::class)->tick();

    expect($run->fresh()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED);
    Mail::assertSent(\App\Mail\Email\RenderedTemplateMail::class);
});
