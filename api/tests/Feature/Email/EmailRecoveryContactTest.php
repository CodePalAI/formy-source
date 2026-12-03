<?php

use App\Models\Email\EmailRecoveryContact;
use App\Models\User;
use App\Service\Email\Recovery\RecoveryContactCoordinator;
use App\Service\Email\Recovery\RecoveryPolicy;
use App\Service\Email\Recovery\RecoveryPurpose;
use App\Service\Email\Recovery\RecoveryStage;
use App\Service\Email\Recovery\RecoveryStateResolver;
use App\Service\Email\TemplateSendOutcome;

/**
 * The recovery rules decide whether a real person gets an email nudging them
 * through a step they are stuck on. Two failure modes matter, and they pull in
 * opposite directions: sending twice, which is what makes a helpful system feel
 * like a spammer, and sending never, which is the reason the feature exists.
 *
 * Most of what follows is about the seam where an operator clicking "send" and
 * the scheduler working its queue can both be about to email the same person.
 */
beforeEach(function () {
    config()->set('email.recovery.enabled', true);
    config()->set('email.recovery.messages_per_purpose', 2);
});

function stuckUser(array $attributes = []): User
{
    return User::factory()->create(array_merge([
        'email_verified_at' => now(),
        'created_at' => now()->subHour(),
    ], $attributes));
}

it('reads a person\'s stage from what they have actually done', function () {
    $resolver = app(RecoveryStateResolver::class);

    $unverified = stuckUser(['email_verified_at' => null]);
    expect($resolver->resolve($unverified)->stage)->toBe(RecoveryStage::Unverified);

    $noForm = stuckUser();
    expect($resolver->resolve($noForm)->stage)->toBe(RecoveryStage::NoForm);
});

it('checks verification before anything else', function () {
    // Somebody can autosave a form before confirming their address. Asking them
    // to share it would be pointless — the confirmation is the thing blocking
    // them, and it is the only message worth sending.
    $user = stuckUser(['email_verified_at' => null]);
    $workspace = createUserWorkspace($user);
    createForm($user, $workspace, ['visibility' => 'draft']);

    expect(app(RecoveryStateResolver::class)->resolve($user)->stage)
        ->toBe(RecoveryStage::Unverified);
});

it('lets only one sender claim a given message', function () {
    $user = stuckUser();
    $coordinator = app(RecoveryContactCoordinator::class);

    $first = $coordinator->reserve($user, RecoveryPurpose::CreateForm, EmailRecoveryContact::CHANNEL_MANUAL);
    expect($first)->not->toBeNull();
    expect($first->ordinal)->toBe(1);

    // The scheduler arriving a moment later must come away empty-handed rather
    // than sending a second copy of the same nudge.
    $second = $coordinator->reserve($user, RecoveryPurpose::CreateForm, EmailRecoveryContact::CHANNEL_AUTOMATIC);
    expect($second)->not->toBeNull();
    expect($second->ordinal)->toBe(2);

    // And once the allowance is spent, nobody gets a slot.
    $third = $coordinator->reserve($user, RecoveryPurpose::CreateForm, EmailRecoveryContact::CHANNEL_AUTOMATIC);
    expect($third)->toBeNull();
    expect($coordinator->remainingAllowance($user, RecoveryPurpose::CreateForm))->toBe(0);
});

it('refuses to insert two claims on the same slot', function () {
    $user = stuckUser();

    EmailRecoveryContact::create([
        'user_id' => $user->id,
        'purpose' => RecoveryPurpose::CreateForm->value,
        'ordinal' => 1,
        'status' => EmailRecoveryContact::STATUS_RESERVED,
        'channel' => EmailRecoveryContact::CHANNEL_MANUAL,
        'reserved_at' => now(),
    ]);

    // This is the guarantee the whole manual/automatic handshake rests on. If
    // the database ever stops enforcing it, everything above is decoration.
    expect(fn () => EmailRecoveryContact::create([
        'user_id' => $user->id,
        'purpose' => RecoveryPurpose::CreateForm->value,
        'ordinal' => 1,
        'status' => EmailRecoveryContact::STATUS_RESERVED,
        'channel' => EmailRecoveryContact::CHANNEL_AUTOMATIC,
        'reserved_at' => now(),
    ]))->toThrow(Illuminate\Database\QueryException::class);
});

it('answers a repeated request with its original result', function () {
    $user = stuckUser();
    $coordinator = app(RecoveryContactCoordinator::class);

    $first = $coordinator->reserve(
        $user,
        RecoveryPurpose::CreateForm,
        EmailRecoveryContact::CHANNEL_MANUAL,
        requestKey: 'admin-double-click',
    );

    $again = $coordinator->reserve(
        $user,
        RecoveryPurpose::CreateForm,
        EmailRecoveryContact::CHANNEL_MANUAL,
        requestKey: 'admin-double-click',
    );

    // A double-click, or a job the queue retried, must not cost a second slot.
    expect($again->id)->toBe($first->id);
    expect(EmailRecoveryContact::count())->toBe(1);
});

it('gives the slot back when nothing was sent', function () {
    $user = stuckUser();
    $coordinator = app(RecoveryContactCoordinator::class);

    $contact = $coordinator->reserve($user, RecoveryPurpose::CreateForm, EmailRecoveryContact::CHANNEL_AUTOMATIC);
    $coordinator->resolve($contact, TemplateSendOutcome::refused('deliverability'));

    // Nothing left the building, so nothing was spent and the person is still
    // owed their first message.
    expect($coordinator->nextOrdinal($user, RecoveryPurpose::CreateForm))->toBe(1);
    expect($coordinator->remainingAllowance($user, RecoveryPurpose::CreateForm))->toBe(2);
});

it('holds the slot when the handoff is uncertain', function () {
    $user = stuckUser();
    $coordinator = app(RecoveryContactCoordinator::class);

    $contact = $coordinator->reserve($user, RecoveryPurpose::CreateForm, EmailRecoveryContact::CHANNEL_AUTOMATIC);
    $coordinator->resolve($contact, TemplateSendOutcome::uncertain('no_ledger_verdict'));

    // We do not know whether it arrived. Guessing "no" risks a duplicate, so
    // the slot stays spent and a human decides.
    expect($contact->fresh()->status)->toBe(EmailRecoveryContact::STATUS_UNCERTAIN);
    expect($coordinator->nextOrdinal($user, RecoveryPurpose::CreateForm))->toBe(2);
});

it('takes back a claim whose sender never came home', function () {
    $user = stuckUser();
    $coordinator = app(RecoveryContactCoordinator::class);

    $contact = $coordinator->reserve($user, RecoveryPurpose::CreateForm, EmailRecoveryContact::CHANNEL_AUTOMATIC);
    $contact->forceFill(['reserved_at' => now()->subHour()])->save();

    // A worker killed between claiming and sending would otherwise lock this
    // person out of their reminder for the rest of the onboarding window.
    expect($coordinator->reclaimStale())->toBe(1);
    expect($coordinator->nextOrdinal($user, RecoveryPurpose::CreateForm))->toBe(1);
});

it('leaves a fresh claim alone', function () {
    $user = stuckUser();
    $coordinator = app(RecoveryContactCoordinator::class);

    $coordinator->reserve($user, RecoveryPurpose::CreateForm, EmailRecoveryContact::CHANNEL_AUTOMATIC);

    // A slow transport is not a dead worker.
    expect($coordinator->reclaimStale())->toBe(0);
});

it('clamps policy values that would be unkind or useless', function () {
    $policy = app(RecoveryPolicy::class);

    $policy->update(['messages_per_purpose' => 99, 'max_per_day' => 0]);

    // Nobody should be able to configure their way to twelve emails a day, and
    // a zero ceiling silently disables the feature while appearing enabled.
    expect($policy->allowanceFor(RecoveryPurpose::CreateForm))->toBeLessThanOrEqual(3);
    expect($policy->maxPerDay())->toBeGreaterThanOrEqual(1);
});
