<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Models\User;
use App\Service\Email\EmailAutomationFunnel;
use App\Service\Email\EmailConversionTracker;
use App\Service\Email\EmailEventBus;

/**
 * Attribution is a claim, so these tests are mostly about what the tracker
 * refuses to claim. A conversion number that is easy to move is a number that
 * will be moved, and then nobody can use it to decide anything.
 */
beforeEach(function () {
    config()->set('email.send_window.categories', []);
});

function convertingAutomation(array $attributes = []): EmailAutomation
{
    $automation = EmailAutomation::factory()->create(array_merge([
        'key' => 'test.converting-'.uniqid(),
        'trigger_event' => 'form.no_responses',
        'goal_event' => 'form.first_submission',
        'goal_window_hours' => 168,
        'status' => EmailAutomation::STATUS_ACTIVE,
    ], $attributes));

    EmailTemplate::factory()->create([
        'key' => 'lifecycle.converting',
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    $automation->steps()->create([
        'position' => 1,
        'type' => EmailAutomationStep::TYPE_SEND,
        'template_key' => 'lifecycle.converting',
    ]);

    return $automation;
}

function ownedForm(User $user): Form
{
    $workspace = Workspace::factory()->create();
    $user->workspaces()->sync([$workspace->id => ['role' => 'admin']]);

    return Form::factory()->create([
        'creator_id' => $user->id,
        'workspace_id' => $workspace->id,
        'properties' => [],
    ]);
}

/** A run that actually sent something, which is the only kind that can convert. */
function runThatSent(EmailAutomation $automation, User $user, mixed $subject, ?\Illuminate\Support\Carbon $sentAt = null): EmailAutomationRun
{
    $run = EmailAutomationRun::factory()->for($automation, 'automation')->create([
        'user_id' => $user->id,
        'email' => $user->email,
        'subject_type' => is_object($subject) ? $subject->getMorphClass() : null,
        'subject_id' => is_object($subject) ? $subject->getKey() : null,
        'status' => EmailAutomationRun::STATUS_COMPLETED,
        'current_position' => 2,
    ]);

    EmailMessage::create([
        'to_email' => $user->email,
        'user_id' => $user->id,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'template_key' => 'lifecycle.converting',
        'email_automation_run_id' => $run->id,
        'status' => EmailMessage::STATUS_SENT,
        'sent_at' => $sentAt ?? now()->subDay(),
    ]);

    return $run;
}

describe('conversion tracking', function () {
    it('credits the journey when the goal happens inside the window', function () {
        $user = User::factory()->create();
        $form = ownedForm($user);
        $automation = convertingAutomation();
        $run = runThatSent($automation, $user, $form);

        app(EmailConversionTracker::class)->record('form.first_submission', $form);

        expect($run->fresh()->converted_at)->not->toBeNull()
            ->and($run->fresh()->conversion_event)->toBe('form.first_submission');
    });

    it('credits the specific email, so a funnel can name the step that worked', function () {
        $user = User::factory()->create();
        $form = ownedForm($user);
        $automation = convertingAutomation();
        $run = runThatSent($automation, $user, $form);

        app(EmailConversionTracker::class)->record('form.first_submission', $form);

        expect(EmailMessage::where('email_automation_run_id', $run->id)->first()->converted_at)
            ->not->toBeNull();
    });

    it('refuses to credit a run that never sent anything', function () {
        // The control group. A user who was enrolled, skipped by a condition,
        // and converted anyway proves the email was unnecessary — counting it
        // would make every journey look like it worked.
        $user = User::factory()->create();
        $form = ownedForm($user);
        $automation = convertingAutomation();

        $run = EmailAutomationRun::factory()->for($automation, 'automation')->create([
            'user_id' => $user->id,
            'subject_type' => $form->getMorphClass(),
            'subject_id' => $form->getKey(),
            'status' => EmailAutomationRun::STATUS_EXITED,
        ]);

        app(EmailConversionTracker::class)->record('form.first_submission', $form);

        expect($run->fresh()->converted_at)->toBeNull();
    });

    it('refuses to credit a goal that happened after the window closed', function () {
        $user = User::factory()->create();
        $form = ownedForm($user);
        $automation = convertingAutomation(['goal_window_hours' => 24]);
        $run = runThatSent($automation, $user, $form, now()->subDays(10));

        app(EmailConversionTracker::class)->record('form.first_submission', $form);

        expect($run->fresh()->converted_at)->toBeNull();
    });

    it('does not credit an email sent after the goal happened', function () {
        $user = User::factory()->create();
        $form = ownedForm($user);
        $automation = convertingAutomation();
        $run = runThatSent($automation, $user, $form, now());

        app(EmailConversionTracker::class)->record('form.first_submission', $form, now()->subHour());

        expect($run->fresh()->converted_at)->toBeNull();
    });

    it('does not credit another customer for the same event', function () {
        $mine = User::factory()->create();
        $theirs = User::factory()->create();
        $myForm = ownedForm($mine);
        $theirForm = ownedForm($theirs);

        $automation = convertingAutomation();
        $myRun = runThatSent($automation, $mine, $myForm);
        $theirRun = runThatSent($automation, $theirs, $theirForm);

        app(EmailConversionTracker::class)->record('form.first_submission', $myForm);

        expect($myRun->fresh()->converted_at)->not->toBeNull()
            ->and($theirRun->fresh()->converted_at)->toBeNull();
    });

    it('converts a run once, however often the goal fires', function () {
        $user = User::factory()->create();
        $form = ownedForm($user);
        $automation = convertingAutomation();
        $run = runThatSent($automation, $user, $form);

        $tracker = app(EmailConversionTracker::class);
        $tracker->record('form.first_submission', $form);
        $first = $run->fresh()->converted_at;

        $this->travel(1)->hours();
        $tracker->record('form.first_submission', $form);

        expect($run->fresh()->converted_at->timestamp)->toBe($first->timestamp);
    });

    it('ignores an automation that declared no goal', function () {
        $user = User::factory()->create();
        $form = ownedForm($user);
        $automation = convertingAutomation(['goal_event' => null]);
        $run = runThatSent($automation, $user, $form);

        app(EmailConversionTracker::class)->record('form.first_submission', $form);

        expect($run->fresh()->converted_at)->toBeNull();
    });

    it('records nothing when the event names nobody', function () {
        // Without a subject or a recipient, "runs of this automation" means all
        // of them, and one anonymous event would convert the whole journey.
        $user = User::factory()->create();
        $form = ownedForm($user);
        $automation = convertingAutomation();
        $run = runThatSent($automation, $user, $form);

        expect(app(EmailConversionTracker::class)->record('form.first_submission', null))->toBe(0)
            ->and($run->fresh()->converted_at)->toBeNull();
    });

    it('is recorded by the event bus, not only by direct calls', function () {
        $user = User::factory()->create();
        $form = ownedForm($user);
        $automation = convertingAutomation();
        $run = runThatSent($automation, $user, $form);

        app(EmailEventBus::class)->dispatch('form.first_submission', $form);

        expect($run->fresh()->converted_at)->not->toBeNull();
    });

    it('still converts a run the same event exits', function () {
        // The goal and the exit are usually the same event. Closing the run
        // must not cost it the credit it just earned.
        $user = User::factory()->create();
        $form = ownedForm($user);
        $automation = convertingAutomation(['exit_events' => ['form.first_submission']]);
        $run = runThatSent($automation, $user, $form);
        $run->update(['status' => EmailAutomationRun::STATUS_ACTIVE]);

        app(EmailEventBus::class)->dispatch('form.first_submission', $form);

        $fresh = $run->fresh();

        expect($fresh->converted_at)->not->toBeNull()
            ->and($fresh->status)->toBe(EmailAutomationRun::STATUS_EXITED);
    });
});

describe('per-step funnel', function () {
    it('reports reach, sends and the gap between them', function () {
        $user = User::factory()->create();
        $form = ownedForm($user);
        $automation = convertingAutomation();

        runThatSent($automation, $user, $form);

        // Reached the step and was not emailed — a failed condition, a
        // suppression, an unsubscribe. The number no open/click report shows.
        EmailAutomationRun::factory()->for($automation, 'automation')->create([
            'user_id' => User::factory()->create()->id,
            'status' => EmailAutomationRun::STATUS_EXITED,
            'current_position' => 1,
        ]);

        $funnel = app(EmailAutomationFunnel::class)->forAutomation($automation->fresh('steps'));
        $step = $funnel['steps'][0];

        expect($funnel['enrolled'])->toBe(2)
            ->and($step['reached'])->toBe(2)
            ->and($step['sent'])->toBe(1)
            ->and($step['not_sent'])->toBe(1)
            ->and($step['stopped_here'])->toBe(1);
    });

    it('reports no rate at all rather than zero when nothing was sent', function () {
        $automation = convertingAutomation();

        $funnel = app(EmailAutomationFunnel::class)->forAutomation($automation->fresh('steps'));

        expect($funnel['conversion_rate'])->toBeNull()
            ->and($funnel['steps'][0]['open_rate'])->toBeNull()
            ->and($funnel['steps'][0]['click_rate'])->toBeNull();
    });

    it('counts conversions per step, not only per journey', function () {
        $user = User::factory()->create();
        $form = ownedForm($user);
        $automation = convertingAutomation();
        runThatSent($automation, $user, $form);

        app(EmailConversionTracker::class)->record('form.first_submission', $form);

        $funnel = app(EmailAutomationFunnel::class)->forAutomation($automation->fresh('steps'));

        expect($funnel['converted'])->toBe(1)
            ->and($funnel['conversion_rate'])->toBe(100.0)
            ->and($funnel['steps'][0]['converted'])->toBe(1);
    });

    it('keeps wait steps in the table with a null send count', function () {
        $automation = convertingAutomation();
        $automation->steps()->create([
            'position' => 2,
            'type' => EmailAutomationStep::TYPE_WAIT,
            'wait_minutes' => 1440,
        ]);

        $funnel = app(EmailAutomationFunnel::class)->forAutomation($automation->fresh('steps'));

        expect($funnel['steps'])->toHaveCount(2)
            ->and($funnel['steps'][1]['type'])->toBe(EmailAutomationStep::TYPE_WAIT)
            ->and($funnel['steps'][1]['sent'])->toBeNull();
    });
});

describe('shipped automations', function () {
    it('declares a goal for every journey that claims to cause something', function () {
        $this->artisan('email:templates:import')->assertSuccessful();
        $this->artisan('email:automations:import')->assertSuccessful();

        $goals = EmailAutomation::query()->pluck('goal_event', 'key');

        expect($goals['engagement.form-no-responses'])->toBe('form.first_submission')
            ->and($goals['billing.past-due-day-7'])->toBe('subscription.payment_recovered')
            ->and($goals['onboarding.no-form-nudge'])->toBe('form.created')
            // Celebrations do not claim to cause anything, so they get no goal.
            // Inventing one would manufacture a conversion rate out of nothing.
            ->and($goals['engagement.first-submission'])->toBeNull()
            ->and($goals['billing.payment-recovered'])->toBeNull();
    });

    it('only ever names a goal the event bus can actually dispatch', function () {
        $this->artisan('email:templates:import')->assertSuccessful();
        $this->artisan('email:automations:import')->assertSuccessful();

        EmailAutomation::query()->whereNotNull('goal_event')->each(function (EmailAutomation $automation) {
            expect(App\Service\Email\EmailTriggerRegistry::exists($automation->goal_event))
                ->toBeTrue();
        });
    });
});
