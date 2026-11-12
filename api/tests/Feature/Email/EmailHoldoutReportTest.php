<?php

use App\Models\Email\EmailHoldoutAssignment;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailSuppression;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Email\EmailHoldoutReport;

/**
 * The report is where a holdout either earns its cost or is quietly misread.
 *
 * Most of these tests are about refusing to overclaim: a rate that is null
 * rather than zero, a lift that says "not a result" below the sample floor,
 * a guardrail that is "unchecked" rather than "passed" when nothing was sent,
 * and a revenue figure we decline to invent.
 */
beforeEach(function () {
    config()->set('email.holdout.enabled', true);
    config()->set('email.holdout.experiment_key', 'report-test');
    config()->set('email.holdout.guardrails.complaint_rate', 0.08);
    config()->set('email.holdout.guardrails.unsubscribe_rate', 0.5);
});

/** An assigned workspace with one member. */
function assignedUser(string $cohort, ?Carbon\Carbon $assignedAt = null): User
{
    $workspace = Workspace::factory()->create();
    $user = User::factory()->create();
    $user->workspaces()->sync([$workspace->id => ['role' => User::ROLE_ADMIN]]);

    EmailHoldoutAssignment::query()->create([
        'workspace_id' => $workspace->id,
        'experiment_key' => 'report-test',
        'cohort' => $cohort,
        'assigned_at' => $assignedAt ?? now(),
    ]);

    return $user->fresh();
}

function publishFormFor(User $user, Carbon\Carbon $at): Form
{
    return Form::factory()->create([
        'creator_id' => $user->id,
        'workspace_id' => $user->workspaces()->first()->id,
        'visibility' => 'public',
        'properties' => [],
        'published_at' => $at,
        'created_at' => $at,
    ]);
}

it('reports nothing rather than zero when no one has been assigned', function () {
    $report = app(EmailHoldoutReport::class)->build();

    expect($report['arms'][EmailHoldoutAssignment::COHORT_TREATMENT]['accounts'])->toBe(0);
    // Null, not 0%. A 0% activation rate reads as a catastrophe; this is an
    // experiment nobody has started.
    expect($report['arms'][EmailHoldoutAssignment::COHORT_TREATMENT]['activation_rate'])->toBeNull();
    expect($report['lift']['activation']['absolute_points'])->toBeNull();
});

it('counts a published form inside the window as activation', function () {
    $user = assignedUser(EmailHoldoutAssignment::COHORT_TREATMENT, now()->subDays(10));
    publishFormFor($user, now()->subDays(8));

    $report = app(EmailHoldoutReport::class)->build();

    expect($report['arms'][EmailHoldoutAssignment::COHORT_TREATMENT]['activated'])->toBe(1);
    expect($report['arms'][EmailHoldoutAssignment::COHORT_TREATMENT]['activation_rate'])->toBe(100.0);
});

it('does not count a publish that happened after the window closed', function () {
    // Otherwise the metric drifts into "did they ever activate", which every
    // journey eventually wins and which answers nothing.
    $user = assignedUser(EmailHoldoutAssignment::COHORT_TREATMENT, now()->subDays(30));
    publishFormFor($user, now()->subDays(2));

    $report = app(EmailHoldoutReport::class)->build();

    expect($report['arms'][EmailHoldoutAssignment::COHORT_TREATMENT]['activated'])->toBe(0);
});

it('does not count a publish that happened before the coin was flipped', function () {
    // The journey cannot have caused something that had already happened.
    $user = assignedUser(EmailHoldoutAssignment::COHORT_TREATMENT, now()->subDay());
    publishFormFor($user, now()->subDays(20));

    $report = app(EmailHoldoutReport::class)->build();

    expect($report['arms'][EmailHoldoutAssignment::COHORT_TREATMENT]['activated'])->toBe(0);
});

it('does not count a draft as activation', function () {
    // `user.activated` fires on draft creation, which is a fine automation
    // trigger and a poor definition of success. A form nobody can answer has
    // not done the job Formy exists to do.
    $user = assignedUser(EmailHoldoutAssignment::COHORT_TREATMENT, now()->subDays(3));

    Form::factory()->create([
        'creator_id' => $user->id,
        'workspace_id' => $user->workspaces()->first()->id,
        'visibility' => 'draft',
        'properties' => [],
        'published_at' => null,
        'created_at' => now()->subDay(),
    ]);

    $report = app(EmailHoldoutReport::class)->build();

    expect($report['arms'][EmailHoldoutAssignment::COHORT_TREATMENT]['activated'])->toBe(0);
});

it('refuses to call a difference in a handful of accounts a result', function () {
    assignedUser(EmailHoldoutAssignment::COHORT_HOLDOUT, now()->subDays(3));
    $treated = assignedUser(EmailHoldoutAssignment::COHORT_TREATMENT, now()->subDays(3));
    publishFormFor($treated, now()->subDay());

    $lift = app(EmailHoldoutReport::class)->build()['lift']['activation'];

    // A hundred-point lift off one account each. The arithmetic is right and
    // the conclusion would be nonsense, which is what `conclusive` is for.
    expect($lift['absolute_points'])->toBe(100.0);
    expect($lift['conclusive'])->toBeFalse();
    expect($lift['significant'])->toBeNull();
});

it('marks an unmeasured guardrail as unchecked, never as passed', function () {
    assignedUser(EmailHoldoutAssignment::COHORT_TREATMENT);

    $rails = app(EmailHoldoutReport::class)->build()['guardrails'];

    expect($rails['complaint']['rate'])->toBeNull();
    // `false` here would let a release through on a measurement nobody made.
    expect($rails['complaint']['breached'])->toBeNull();
    expect(app(EmailHoldoutReport::class)->build()['guardrails_breached'])->toBeFalse();
});

it('breaches the complaint guardrail when the rate goes over the line', function () {
    $user = assignedUser(EmailHoldoutAssignment::COHORT_TREATMENT);

    EmailMessage::factory()->count(3)->create([
        'user_id' => $user->id,
        'to_email' => $user->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'status' => EmailMessage::STATUS_DELIVERED,
        'sent_at' => now(),
    ]);

    EmailMessage::factory()->create([
        'user_id' => $user->id,
        'to_email' => $user->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'status' => EmailMessage::STATUS_COMPLAINED,
        'sent_at' => now(),
    ]);

    $report = app(EmailHoldoutReport::class)->build();

    expect($report['guardrails']['complaint']['breached'])->toBeTrue();
    expect($report['guardrails_breached'])->toBeTrue();
});

it('measures the guardrails on the arm that actually received mail', function () {
    // Not a formality. A holdout account contributes nothing to the
    // denominator — its messages are shadow records and were never sent — but
    // it can still contribute to the numerator, because somebody who receives
    // no optional mail can still have opted out. Counting them inflates the
    // one rate the guardrail exists to read honestly, in the direction that
    // stops a journey which is doing no harm.
    $treated = assignedUser(EmailHoldoutAssignment::COHORT_TREATMENT);
    $heldOut = assignedUser(EmailHoldoutAssignment::COHORT_HOLDOUT);

    EmailMessage::factory()->count(2)->create([
        'user_id' => $treated->id,
        'to_email' => $treated->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'status' => EmailMessage::STATUS_DELIVERED,
        'sent_at' => now(),
    ]);

    EmailSuppression::query()->create([
        'email' => $heldOut->email,
        'scope' => EmailSuppression::SCOPE_OPTIONAL,
        'reason' => EmailSuppression::REASON_UNSUBSCRIBE,
    ]);

    $rails = app(EmailHoldoutReport::class)->build()['guardrails'];

    expect($rails['complaint']['sent'])->toBe(2);
    expect($rails['unsubscribe']['events'])->toBe(0);
    expect($rails['unsubscribe']['breached'])->toBeFalse();
});

it('does not blame this journey for an unsubscribe that predates it', function () {
    $user = assignedUser(EmailHoldoutAssignment::COHORT_TREATMENT, now()->subDay());

    EmailMessage::factory()->create([
        'user_id' => $user->id,
        'to_email' => $user->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'status' => EmailMessage::STATUS_DELIVERED,
        'sent_at' => now(),
    ]);

    EmailSuppression::query()->create([
        'email' => $user->email,
        'scope' => EmailSuppression::SCOPE_OPTIONAL,
        'reason' => EmailSuppression::REASON_UNSUBSCRIBE,
    ])->forceFill(['created_at' => now()->subYear()])->save();

    expect(app(EmailHoldoutReport::class)->build()['guardrails']['unsubscribe']['events'])->toBe(0);
});

it('says outright that revenue per account cannot be computed', function () {
    // The prices live at Paddle. An absent column reads as an oversight and
    // invites somebody to fill it with an assumption.
    $revenue = app(EmailHoldoutReport::class)->build()['revenue_per_account'];

    expect($revenue['available'])->toBeFalse();
    expect($revenue['reason'])->toContain('Paddle');
});

it('counts a person in two assigned workspaces once', function () {
    $userOne = assignedUser(EmailHoldoutAssignment::COHORT_TREATMENT, now()->subDays(5));
    $second = Workspace::factory()->create();
    $userOne->workspaces()->attach($second->id, ['role' => User::ROLE_ADMIN]);

    EmailHoldoutAssignment::query()->create([
        'workspace_id' => $second->id,
        'experiment_key' => 'report-test',
        'cohort' => EmailHoldoutAssignment::COHORT_TREATMENT,
        'assigned_at' => now()->subDay(),
    ]);

    $arm = app(EmailHoldoutReport::class)->build()['arms'][EmailHoldoutAssignment::COHORT_TREATMENT];

    // Two workspaces, one person. Counting them twice would weight one
    // household's outcome above everybody else's.
    expect($arm['workspaces'])->toBe(2);
    expect($arm['accounts'])->toBe(1);
});

it('fails the command when a guardrail is breached', function () {
    // The non-zero exit is the whole mechanism. A guardrail that only tints a
    // dashboard is one somebody has to remember to look at.
    $user = assignedUser(EmailHoldoutAssignment::COHORT_TREATMENT);

    EmailMessage::factory()->create([
        'user_id' => $user->id,
        'to_email' => $user->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'status' => EmailMessage::STATUS_COMPLAINED,
        'sent_at' => now(),
    ]);

    EmailMessage::factory()->create([
        'user_id' => $user->id,
        'to_email' => $user->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'status' => EmailMessage::STATUS_DELIVERED,
        'sent_at' => now(),
    ]);

    $this->artisan('formy:email:holdout-report')->assertExitCode(1);
});

it('passes the command when nothing is breached', function () {
    assignedUser(EmailHoldoutAssignment::COHORT_TREATMENT);

    $this->artisan('formy:email:holdout-report')->assertExitCode(0);
});

it('lets an operator override the failure deliberately', function () {
    $user = assignedUser(EmailHoldoutAssignment::COHORT_TREATMENT);

    EmailMessage::factory()->create([
        'user_id' => $user->id,
        'to_email' => $user->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'status' => EmailMessage::STATUS_COMPLAINED,
        'sent_at' => now(),
    ]);

    $this->artisan('formy:email:holdout-report --ignore-guardrails')->assertExitCode(0);
});
