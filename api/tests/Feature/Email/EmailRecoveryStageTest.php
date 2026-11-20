<?php

use App\Http\Middleware\TrackUserActivity;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Email\Recovery\RecoveryPolicy;
use App\Service\Email\Recovery\RecoveryPurpose;
use App\Service\Email\Recovery\RecoveryStage;
use App\Service\Email\Recovery\RecoveryStateResolver;
use Illuminate\Support\Facades\Config;

/**
 * Deciding which of the stuck stages somebody is actually in.
 *
 * This is the classification every other part of recovery is downstream of. A
 * wrong answer here does not produce a missing email; it produces a confident,
 * well-written email about the wrong problem — "we noticed you haven't created
 * a form yet" to somebody staring at three of them. That is worse than silence
 * and is the failure most likely to make a customer stop reading our mail.
 *
 * The awkward cases are all here on purpose: the OAuth signup that arrives
 * pre-verified, the person who built something before confirming their
 * address, the form that was closed, the response that was never finished, and
 * the account that shares a workspace with somebody else's work.
 */
beforeEach(function () {
    Config::set('opnform.admin_emails', ['stage-admin@example.com']);
});

function resolver(): RecoveryStateResolver
{
    return app(RecoveryStateResolver::class);
}

it('puts an unverified signup in the verification stage', function () {
    $user = User::factory()->create([
        'email_verified_at' => null,
        'created_at' => now()->subHour(),
    ]);

    $state = resolver()->resolve($user);

    expect($state->stage)->toBe(RecoveryStage::Unverified)
        ->and($state->purpose())->toBe(RecoveryPurpose::VerifyEmail)
        // Measured from signup: there is no other clock for somebody who has
        // not done anything yet.
        ->and($state->stageSince->toIso8601String())->toBe($user->created_at->toIso8601String());
});

it('keeps somebody unverified even after they have built something', function () {
    $user = User::factory()->create(['email_verified_at' => null]);
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public']);

    $state = resolver()->resolve($user);

    // Verification is the rung everything else stands on: an unverified
    // account cannot reliably receive the response notifications that make a
    // published form worth having. "Finish signing up" stays the honest next
    // step regardless of what else they managed.
    expect($state->stage)->toBe(RecoveryStage::Unverified)
        ->and($state->formCount)->toBe(1);
});

it('measures the empty-account stage from verification, not from signup', function () {
    $user = User::factory()->create([
        'created_at' => now()->subDays(9),
        'email_verified_at' => now()->subMinutes(4),
    ]);

    $state = resolver()->resolve($user);

    // Somebody who confirmed their address four minutes ago is at the start of
    // this stage even though they registered last week. Anchoring on signup
    // would fire the "create your first form" reminder the instant they
    // clicked the verification link.
    expect($state->stage)->toBe(RecoveryStage::NoForm)
        ->and($state->stageSince->toIso8601String())
        ->toBe($user->email_verified_at->toIso8601String());
});

it('treats an OAuth signup that arrives already verified as needing a form', function () {
    // Social signup writes `email_verified_at` straight onto the row. The
    // person never saw a verification email and must never be sent one.
    $user = User::factory()->create([
        'created_at' => now()->subMinutes(2),
        'email_verified_at' => now()->subMinutes(2),
    ]);

    $state = resolver()->resolve($user);

    expect($state->stage)->toBe(RecoveryStage::NoForm)
        ->and($state->purpose())->toBe(RecoveryPurpose::CreateForm);
});

it('recognises a draft as unfinished work rather than an empty account', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subHours(2)]);
    $workspace = $this->createUserWorkspace($user);
    $draft = $this->createForm($user, $workspace, [
        'title' => 'טיוטה',
        'visibility' => 'draft',
    ]);

    $state = resolver()->resolve($user);

    expect($state->stage)->toBe(RecoveryStage::DraftForm)
        // Deliberately the same purpose as a published form with no answers.
        // Purpose is the budget; stage picks the words. Sharing one budget is
        // what stops somebody who publishes mid-sequence from being handed a
        // fresh pair of reminders about the same form.
        ->and($state->purpose())->toBe(RecoveryPurpose::FirstResponse)
        ->and($state->form?->id)->toBe($draft->id);
});

it('talks about the draft they touched last', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subDays(2)]);
    $workspace = $this->createUserWorkspace($user);

    $abandoned = $this->createForm($user, $workspace, ['title' => 'ישן', 'visibility' => 'draft']);
    $abandoned->forceFill(['updated_at' => now()->subDays(2)])->save();

    $recent = $this->createForm($user, $workspace, ['title' => 'חדש', 'visibility' => 'draft']);
    $recent->forceFill(['updated_at' => now()->subMinutes(10)])->save();

    // Newest first here: the draft they were trying to finish is the one worth
    // offering help with.
    expect(resolver()->resolve($user)->form?->id)->toBe($recent->id);
});

it('moves to waiting-for-answers once a form is public', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subDays(2)]);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public']);
    $form->forceFill(['published_at' => now()->subDay()])->save();

    $state = resolver()->resolve($user);

    expect($state->stage)->toBe(RecoveryStage::PublishedNoResponses)
        ->and($state->purpose())->toBe(RecoveryPurpose::FirstResponse)
        // From publication, not creation: the wait for an answer starts when
        // the form could first receive one.
        ->and($state->stageSince->toIso8601String())->toBe($form->published_at->toIso8601String());
});

it('talks about the form that has been waiting longest', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subDays(5)]);
    $workspace = $this->createUserWorkspace($user);

    $newer = $this->createForm($user, $workspace, ['title' => 'חדש', 'visibility' => 'public']);
    $newer->forceFill(['published_at' => now()->subDay()])->save();

    $older = $this->createForm($user, $workspace, ['title' => 'ותיק', 'visibility' => 'public']);
    $older->forceFill(['published_at' => now()->subDays(4)])->save();

    expect(resolver()->resolve($user)->form?->id)->toBe($older->id);
});

it('does not count a closed form as something waiting for answers', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subDays(2)]);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public']);
    $form->forceFill(['closes_at' => now()->subHour(), 'published_at' => now()->subDay()])->save();

    // A closed form cannot receive a response, so "nobody has answered yet" is
    // not a problem we can help with. It falls back to the unfinished-work
    // stage, which is the honest description of what they have.
    expect(resolver()->resolve($user)->stage)->toBe(RecoveryStage::DraftForm);
});

it('does not treat an abandoned half-filled response as activation', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subDays(2)]);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public']);
    $form->forceFill(['published_at' => now()->subDay()])->save();
    $form->submissions()->create(['status' => 'partial', 'data' => []]);

    // Somebody who started typing and left is exactly the person who most
    // needs the "nobody has answered yet" nudge. Counting them as activated
    // would exclude the one case the message exists for.
    $state = resolver()->resolve($user);

    expect($state->stage)->toBe(RecoveryStage::PublishedNoResponses)
        ->and($state->completedResponses)->toBe(0);
});

it('stops entirely at the first completed response', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subDays(2)]);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public']);
    $form->submissions()->create(['status' => 'completed', 'data' => []]);

    $state = resolver()->resolve($user);

    expect($state->stage)->toBe(RecoveryStage::Activated)
        ->and($state->stage->isComplete())->toBeTrue()
        ->and($state->purpose())->toBeNull()
        // Nothing to measure from: there is no next message.
        ->and($state->stageSince)->toBeNull();
});

it('does not credit somebody with a colleague\'s response', function () {
    $owner = User::factory()->create(['email_verified_at' => now()->subDays(2)]);
    $colleague = User::factory()->create(['email_verified_at' => now()->subDays(2)]);

    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, ['visibility' => 'public']);
    $form->submissions()->create(['status' => 'completed', 'data' => []]);

    // The colleague built nothing and received nothing. Sharing a workspace
    // with an active teammate must not make them look activated.
    expect(resolver()->resolve($colleague)->stage)->toBe(RecoveryStage::NoForm);
});

it('returns to the empty-account stage when the only form is deleted', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subDays(2)]);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft']);

    expect(resolver()->resolve($user)->stage)->toBe(RecoveryStage::DraftForm);

    $form->delete();

    expect(resolver()->resolve($user)->stage)->toBe(RecoveryStage::NoForm);
});

it('orders the stages so progress can be detected', function () {
    // `hasMovedPast` is what stops a queued reminder from arriving after the
    // person solved the problem it was about. It depends entirely on this
    // ordering being right.
    $ranks = collect(RecoveryStage::cases())
        ->mapWithKeys(fn (RecoveryStage $stage) => [$stage->value => $stage->rank()]);

    expect($ranks[RecoveryStage::Unverified->value])
        ->toBeLessThan($ranks[RecoveryStage::NoForm->value])
        ->and($ranks[RecoveryStage::NoForm->value])
        ->toBeLessThan($ranks[RecoveryStage::DraftForm->value])
        ->and($ranks[RecoveryStage::DraftForm->value])
        ->toBeLessThan($ranks[RecoveryStage::PublishedNoResponses->value])
        ->and($ranks[RecoveryStage::PublishedNoResponses->value])
        ->toBeLessThan($ranks[RecoveryStage::Activated->value]);
});

it('sees a person who moved on while a reminder was queued', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subDays(2)]);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public']);
    $form->submissions()->create(['status' => 'completed', 'data' => []]);

    $state = resolver()->resolve($user);

    // The run was scheduled when they had nothing. By the time it reaches its
    // send step they are done, and sending anyway is the embarrassing case.
    expect(resolver()->hasMovedPast($state, RecoveryStage::NoForm))->toBeTrue()
        ->and(resolver()->hasMovedPast($state, RecoveryStage::Activated))->toBeFalse();
});

it('refuses to write to an account that should not be contacted', function () {
    $blocked = User::factory()->create(['blocked_at' => now()]);
    $fine = User::factory()->create(['email_verified_at' => now()]);

    expect(resolver()->isContactable($blocked))->toBeFalse()
        ->and(resolver()->isContactable($fine))->toBeTrue();
});

/**
 * Presence, and the difference between "away" and "we cannot tell".
 *
 * A new account now lands directly in form creation, so the three minutes
 * before the first-form reminder are spent on the very screen the reminder is
 * about. Getting this wrong does not delay an email, it sends one to somebody
 * mid-thought about the thing we are asking them to do.
 */
it('trusts a real presence ping at its own precision', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subHour()]);
    $policy = app(RecoveryPolicy::class);

    $user->forceFill(['last_present_at' => now()->subMinute()])->save();
    expect(resolver()->isActiveNow($user->fresh(), $policy))->toBeTrue();

    // Past the grace, and this signal is precise enough to say so.
    $user->forceFill(['last_present_at' => now()->subMinutes(10)])->save();
    expect(resolver()->isActiveNow($user->fresh(), $policy))->toBeFalse();
});

it('does not call somebody idle on a signal that is only written periodically', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subHour()]);
    $policy = app(RecoveryPolicy::class);

    // Never pinged presence -- they have read the page without touching it --
    // so all we have is the throttled request signal. Aged to just past the
    // bare grace, where the naive reading calls them away, but still inside
    // the grace plus the writer's own resolution -- so this person may well be
    // looking at the screen. Expressed against the policy rather than as a
    // literal, because the number this lands on moves with the throttle and
    // the rule under test is the pad, not the number.
    $user->forceFill([
        'last_present_at' => null,
        'last_seen_at' => now()->subMinutes($policy->inactivityGraceMinutes())->subSeconds(30),
    ])->save();

    expect(resolver()->isActiveNow($user->fresh(), $policy))->toBeTrue();
});

it('still stops waiting for somebody who really did leave', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subHour()]);
    $policy = app(RecoveryPolicy::class);

    // Beyond the write throttle plus the grace, the signal has stopped meaning
    // anything. Holding here is what would protect a closed tab forever.
    $user->forceFill([
        'last_present_at' => null,
        'last_seen_at' => now()->subMinutes(TrackUserActivity::THROTTLE_MINUTES + 10),
    ])->save();

    expect(resolver()->isActiveNow($user->fresh(), $policy))->toBeFalse();
});

it('treats an account that has never reported anything as away', function () {
    $user = User::factory()->create(['email_verified_at' => now()->subHour()]);

    $user->forceFill(['last_present_at' => null, 'last_seen_at' => null])->save();

    // The person the reminders exist for. Absence of evidence must not become
    // an indefinite hold.
    expect(resolver()->isActiveNow($user->fresh(), app(RecoveryPolicy::class)))->toBeFalse();
});
