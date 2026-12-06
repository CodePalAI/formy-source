<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailHoldoutAssignment;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Email\EmailEventBus;
use App\Service\Email\EmailHoldout;
use Illuminate\Support\Facades\Mail;

/**
 * A holdout is the only thing that can tell us whether the onboarding journey
 * causes activation or merely accompanies it. It is also the only feature in
 * the email system whose correct behaviour is to *not* send somebody an email
 * they would otherwise have received, which makes its edges unusually
 * expensive to get wrong.
 *
 * These tests are mostly about the edges: essential mail is never withheld,
 * teammates never land in opposite arms, and nobody moves between arms after
 * the fact.
 */
beforeEach(function () {
    Mail::fake();
    config()->set('email.automations.enabled', true);
    config()->set('email.send_window.categories', []);
    config()->set('email.holdout.enabled', true);
    config()->set('email.holdout.experiment_key', 'test-experiment');
    config()->set('email.holdout.fraction', 0.5);
});

function holdoutUser(?Workspace $workspace = null): User
{
    $user = User::factory()->create();
    $workspace ??= Workspace::factory()->create();
    $user->workspaces()->sync([$workspace->id => ['role' => User::ROLE_ADMIN]]);

    return $user->fresh();
}

/** Put a workspace in a known arm, rather than hoping the hash cooperates. */
function assignWorkspace(Workspace $workspace, string $cohort): EmailHoldoutAssignment
{
    return EmailHoldoutAssignment::query()->create([
        'workspace_id' => $workspace->id,
        'experiment_key' => 'test-experiment',
        'cohort' => $cohort,
        'assigned_at' => now(),
    ]);
}

/** An automation that sends immediately on the given trigger. */
function holdoutAutomation(string $trigger, string $templateKey = 'lifecycle.holdout'): EmailAutomation
{
    EmailTemplate::factory()->create([
        'key' => $templateKey,
        'category' => 'lifecycle',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    $automation = EmailAutomation::factory()->create([
        'trigger_event' => $trigger,
        'status' => EmailAutomation::STATUS_ACTIVE,
    ]);

    EmailAutomationStep::factory()
        ->for($automation, 'automation')
        ->create(['position' => 1, 'template_key' => $templateKey]);

    return $automation;
}

it('withholds optional onboarding mail from the holdout arm', function () {
    $workspace = Workspace::factory()->create();
    assignWorkspace($workspace, EmailHoldoutAssignment::COHORT_HOLDOUT);
    $user = holdoutUser($workspace);

    holdoutAutomation('user.no_form_created');
    app(EmailEventBus::class)->dispatch('user.no_form_created', $user);

    Mail::assertNothingSent();

    $run = EmailAutomationRun::query()->where('user_id', $user->id)->first();
    expect($run->is_shadow)->toBeTrue();
    expect($run->holdout_cohort)->toBe(EmailHoldoutAssignment::COHORT_HOLDOUT);
});

it('records what the holdout arm would have received, so there is something to compare', function () {
    // A holdout that simply sent nothing would leave us comparing activation
    // against an unknown: we would not know which people the journey would
    // even have spoken to. The shadow record is the missing half.
    $workspace = Workspace::factory()->create();
    assignWorkspace($workspace, EmailHoldoutAssignment::COHORT_HOLDOUT);
    $user = holdoutUser($workspace);

    holdoutAutomation('user.no_form_created');
    app(EmailEventBus::class)->dispatch('user.no_form_created', $user);

    $shadow = EmailMessage::query()->where('user_id', $user->id)->first();

    expect($shadow)->not->toBeNull();
    expect($shadow->status)->toBe(EmailMessage::STATUS_SHADOW);
    expect($shadow->template_key)->toBe('lifecycle.holdout');
    // Told apart from an operator trialling an unlaunched journey, which
    // reaches the same code path and is not evidence of anything.
    expect($shadow->metadata['shadow_reason'])->toBe('holdout');
});

it('sends to the treatment arm exactly as if no experiment were running', function () {
    $workspace = Workspace::factory()->create();
    assignWorkspace($workspace, EmailHoldoutAssignment::COHORT_TREATMENT);
    $user = holdoutUser($workspace);

    holdoutAutomation('user.no_form_created');
    app(EmailEventBus::class)->dispatch('user.no_form_created', $user);

    Mail::assertSentCount(1);

    $run = EmailAutomationRun::query()->where('user_id', $user->id)->first();
    expect($run->is_shadow)->toBeFalse();
    // Recorded on the run as well as the assignment, so reporting can say what
    // arm this run belonged to without re-deriving it months later.
    expect($run->holdout_cohort)->toBe(EmailHoldoutAssignment::COHORT_TREATMENT);
});

it('never withholds essential mail, whatever arm the account is in', function (string $trigger) {
    // The single most important property in this file. A holdout exists to
    // measure an onboarding journey; an account that cannot verify its address
    // or hear that its card was declined is not a measurement, it is a
    // customer we broke on purpose.
    $workspace = Workspace::factory()->create();
    assignWorkspace($workspace, EmailHoldoutAssignment::COHORT_HOLDOUT);
    $user = holdoutUser($workspace);

    holdoutAutomation($trigger, 'lifecycle.essential');
    app(EmailEventBus::class)->dispatch($trigger, $user);

    Mail::assertSentCount(1);
    expect(EmailAutomationRun::query()->where('user_id', $user->id)->first()->is_shadow)->toBeFalse();
})->with([
    'subscription.past_due',
    'user.registered',
    'user.email_verified',
]);

it('puts teammates in the same arm', function () {
    // Two colleagues building the same form affect the same outcome. Splitting
    // them across arms contaminates both: the holdout half hears about the
    // journey from the treatment half over lunch.
    $workspace = Workspace::factory()->create();
    assignWorkspace($workspace, EmailHoldoutAssignment::COHORT_HOLDOUT);

    $one = holdoutUser($workspace);
    $two = holdoutUser($workspace);

    $holdout = app(EmailHoldout::class);

    expect($holdout->assign($one)->cohort)->toBe(EmailHoldoutAssignment::COHORT_HOLDOUT);
    expect($holdout->assign($two)->cohort)->toBe(EmailHoldoutAssignment::COHORT_HOLDOUT);
    expect(EmailHoldoutAssignment::query()->count())->toBe(1);
});

it('does not move an account between arms when the fraction changes', function () {
    // The reason assignment is a row and not a hash. Raise the holdout from
    // 10% to 50% against a live hash and a share of accounts change arms
    // mid-experiment, carrying their already-accrued outcomes with them, and
    // the result is a difference nobody caused.
    config()->set('email.holdout.fraction', 0.0);

    $user = holdoutUser();
    $holdout = app(EmailHoldout::class);

    $first = $holdout->assign($user);
    expect($first->cohort)->toBe(EmailHoldoutAssignment::COHORT_TREATMENT);

    config()->set('email.holdout.fraction', 0.5);

    expect($holdout->assign($user)->cohort)->toBe(EmailHoldoutAssignment::COHORT_TREATMENT);
    expect(EmailHoldoutAssignment::query()->count())->toBe(1);
});

it('draws afresh for a new experiment rather than holding the same people out twice', function () {
    // Otherwise an unlucky workspace becomes a permanently under-served one.
    $workspace = Workspace::factory()->create();
    $user = holdoutUser($workspace);
    $holdout = app(EmailHoldout::class);

    $holdout->assign($user);

    config()->set('email.holdout.experiment_key', 'second-experiment');
    $holdout->assign($user->fresh());

    expect(EmailHoldoutAssignment::query()->count())->toBe(2);
    expect(EmailHoldoutAssignment::query()->pluck('experiment_key')->sort()->values()->all())
        ->toBe(['second-experiment', 'test-experiment']);
});

it('assigns nobody and withholds nothing while the experiment is off', function () {
    config()->set('email.holdout.enabled', false);
    config()->set('email.holdout.fraction', 0.5);

    $user = holdoutUser();

    holdoutAutomation('user.no_form_created');
    app(EmailEventBus::class)->dispatch('user.no_form_created', $user);

    Mail::assertSentCount(1);
    expect(EmailHoldoutAssignment::query()->count())->toBe(0);
    expect(EmailAutomationRun::query()->where('user_id', $user->id)->first()->holdout_cohort)->toBeNull();
});

it('refuses to hold out more than half, whatever the config says', function () {
    config()->set('email.holdout.fraction', 0.9);

    expect(app(EmailHoldout::class)->fraction())->toBe(0.5);

    config()->set('email.holdout.fraction', -1.0);
    expect(app(EmailHoldout::class)->fraction())->toBe(0.0);
});

it('leaves an account with no workspace out of the experiment rather than guessing', function () {
    // Nothing to randomise by. Counting them in an arm would put somebody in a
    // comparison they were never assigned to; withholding their mail on a
    // coin we never flipped is worse still.
    $user = User::factory()->create();

    expect(app(EmailHoldout::class)->assign($user))->toBeNull();
    expect(app(EmailHoldout::class)->withholds($user, 'user.no_form_created'))->toBeFalse();
});

it('splits workspaces roughly in the proportion asked for', function () {
    // A deterministic hash can be deterministic and still be badly skewed. The
    // bounds are wide because the sample is small; they are here to catch a
    // bucketing bug, not to test a random number generator.
    config()->set('email.holdout.fraction', 0.5);

    $holdout = app(EmailHoldout::class);
    $heldOut = 0;
    $total = 60;

    for ($i = 0; $i < $total; $i++) {
        $assignment = $holdout->assign(holdoutUser());

        if ($assignment->isHoldout()) {
            $heldOut++;
        }
    }

    expect($heldOut)->toBeGreaterThan($total * 0.25);
    expect($heldOut)->toBeLessThan($total * 0.75);
});
