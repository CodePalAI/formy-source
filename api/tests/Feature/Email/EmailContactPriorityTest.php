<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailJourneyEvent;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\ContactPriority;
use App\Service\Email\EmailAutomationEngine;
use App\Service\Email\Recovery\RecoveryDecision;
use Illuminate\Support\Facades\Mail;

/**
 * The ceiling hands out one slot a day. These tests are about who gets it.
 *
 * Before arbitration existed, the answer was "whoever was enrolled first",
 * which meant a monthly promotion could take the slot an account blocker
 * needed and then hold it shut for the whole cooldown. The ceiling created
 * that problem, so the ranking is part of the same fix rather than a later
 * refinement.
 */
beforeEach(function () {
    Mail::fake();
    $this->freezeTime();

    config()->set('email.automations.enabled', true);
    config()->set('email.send_window.categories', []);
    config()->set('email.contact_ceiling.enabled', true);
    config()->set('email.contact_ceiling.cooldown_hours', 24);
    config()->set('email.contact_ceiling.max_per_week', 7);
    config()->set('email.contact_ceiling.max_per_month', 30);
});

function priorityTemplate(string $key): EmailTemplate
{
    return EmailTemplate::factory()->create([
        'key' => $key,
        'category' => 'lifecycle',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);
}

/** A journey that is due right now and whose only step is to send. */
function dueRunFor(User $user, string $trigger, string $templateKey, ?Carbon\Carbon $dueAt = null): EmailAutomationRun
{
    $automation = EmailAutomation::factory()->create([
        'trigger_event' => $trigger,
        'status' => EmailAutomation::STATUS_ACTIVE,
    ]);

    EmailAutomationStep::factory()
        ->for($automation, 'automation')
        ->send($templateKey)
        ->create(['position' => 1]);

    return EmailAutomationRun::factory()->create([
        'email_automation_id' => $automation->id,
        'user_id' => $user->id,
        // The subject, not just the addressee. Journeys that mint a link check
        // that the run still points at the person it was opened for, and a run
        // with no subject fails that check rather than winning the slot and
        // sending nothing.
        'subject_type' => $user->getMorphClass(),
        'subject_id' => $user->id,
        'email' => $user->email,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'current_position' => 0,
        'next_run_at' => $dueAt ?? now()->subMinute(),
    ]);
}

it('gives the slot to the account blocker, not to whoever queued first', function () {
    // Unverified, because that is what the blocker journey is about: a
    // verified address is an exit condition on it, and a run that exits is not
    // a run that lost.
    $user = User::factory()->create(['email_verified_at' => null]);
    priorityTemplate('lifecycle.promo');
    priorityTemplate('lifecycle.blocker');

    // The promotion is scheduled earlier, so plain `orderBy('next_run_at')`
    // would have reached it first and spent the day's only slot on it.
    //
    // Its trigger appears in no tier, which is how a promotion is normally
    // expressed: the `promotion` list in config is empty because an unranked
    // journey already lands there, and precedence is granted on purpose or
    // not at all.
    $promo = dueRunFor($user, 'marketing.feature_digest', 'lifecycle.promo', now()->subHours(3));
    $blocker = dueRunFor($user, 'user.email_unverified', 'lifecycle.blocker', now()->subMinute());

    app(EmailAutomationEngine::class)->tick();

    // Exactly one went out, and it was the blocker: its run reached the end
    // of its journey while the promotion is still sitting on its send step.
    Mail::assertSentCount(1);
    expect($blocker->fresh()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED);

    // The promotion is not lost, only made to wait its turn.
    expect($promo->fresh())
        ->status->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->next_run_at->not->toBeNull();
});

it('does not reorder journeys belonging to different people', function () {
    // Arbitration is about one person's slot. Two recipients are not in
    // competition, and ranking must not starve one of them.
    $first = User::factory()->create();
    $second = User::factory()->create();
    priorityTemplate('lifecycle.promo');
    priorityTemplate('lifecycle.blocker');

    dueRunFor($first, 'subscription.started', 'lifecycle.promo');
    dueRunFor($second, 'subscription.past_due', 'lifecycle.blocker');

    app(EmailAutomationEngine::class)->tick();

    Mail::assertSentCount(2);
    expect(EmailAutomationRun::query()->where('status', EmailAutomationRun::STATUS_COMPLETED)->count())
        ->toBe(2);
});

it('keeps schedule order between journeys of equal rank', function () {
    $user = User::factory()->create();
    priorityTemplate('lifecycle.early');
    priorityTemplate('lifecycle.late');

    $early = dueRunFor($user, 'user.no_form_created', 'lifecycle.early', now()->subHours(3));
    dueRunFor($user, 'form.no_responses', 'lifecycle.late', now()->subMinute());

    app(EmailAutomationEngine::class)->tick();

    Mail::assertSentCount(1);
    expect($early->fresh()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED);
});

it('ranks an unrecognised trigger last rather than granting it precedence', function () {
    $user = User::factory()->create();
    priorityTemplate('lifecycle.unknown');
    priorityTemplate('lifecycle.stage');

    $unknown = dueRunFor($user, 'something.nobody.registered', 'lifecycle.unknown', now()->subHours(3));
    $stage = dueRunFor($user, 'user.no_form_created', 'lifecycle.stage', now()->subMinute());

    app(EmailAutomationEngine::class)->tick();

    Mail::assertSentCount(1);
    expect($stage->fresh()->status)->toBe(EmailAutomationRun::STATUS_COMPLETED);
    expect($unknown->fresh()->status)->toBe(EmailAutomationRun::STATUS_ACTIVE);
});

it('gives up on a proactive run that has been outranked for too long', function () {
    config()->set('email.contact_priority.max_deferral_days', 7);

    $user = User::factory()->create();
    priorityTemplate('lifecycle.promo');

    $promo = dueRunFor($user, 'marketing.feature_digest', 'lifecycle.promo');
    // Enrolled well over a week ago and still waiting: the thing it wants to
    // say stopped being true long before it would get its turn.
    $promo->forceFill(['created_at' => now()->subDays(9)])->save();

    // Somebody else already took today's slot.
    EmailMessage::factory()->create([
        'user_id' => $user->id,
        'to_email' => $user->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'initiation' => EmailMessage::INITIATION_PROACTIVE,
        'status' => EmailMessage::STATUS_DELIVERED,
        'created_at' => now()->subHour(),
    ]);

    app(EmailAutomationEngine::class)->tick();

    expect($promo->fresh())
        ->status->toBe(EmailAutomationRun::STATUS_EXITED)
        ->exit_reason->toBe('stale_after_deferral')
        ->next_run_at->toBeNull();

    Mail::assertNothingSent();
});

it('keeps waiting when the deferral is still inside the window', function () {
    config()->set('email.contact_priority.max_deferral_days', 7);

    $user = User::factory()->create();
    priorityTemplate('lifecycle.promo');

    $promo = dueRunFor($user, 'marketing.feature_digest', 'lifecycle.promo');
    $promo->forceFill(['created_at' => now()->subDay()])->save();

    EmailMessage::factory()->create([
        'user_id' => $user->id,
        'to_email' => $user->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'initiation' => EmailMessage::INITIATION_PROACTIVE,
        'status' => EmailMessage::STATUS_DELIVERED,
        'created_at' => now()->subHour(),
    ]);

    app(EmailAutomationEngine::class)->tick();

    expect($promo->fresh())
        ->status->toBe(EmailAutomationRun::STATUS_ACTIVE)
        ->exit_reason->toBeNull()
        ->next_run_at->not->toBeNull();
});

it('writes the cancellation into the journey, so the silence can be explained', function () {
    // The one stop that is our decision rather than a fact about the
    // recipient. It used to live only in the application log, so a customer
    // asking why they never heard anything produced an operator finding no
    // decision, no message and no reason — the exact shape of a bug, for
    // behaviour working as designed.
    config()->set('email.contact_priority.max_deferral_days', 7);

    $user = User::factory()->create();
    priorityTemplate('lifecycle.promo');

    $promo = dueRunFor($user, 'marketing.feature_digest', 'lifecycle.promo');
    $promo->forceFill(['created_at' => now()->subDays(9)])->save();

    EmailMessage::factory()->create([
        'user_id' => $user->id,
        'to_email' => $user->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'initiation' => EmailMessage::INITIATION_PROACTIVE,
        'status' => EmailMessage::STATUS_DELIVERED,
        'created_at' => now()->subHour(),
    ]);

    app(EmailAutomationEngine::class)->tick();

    $cancellation = EmailJourneyEvent::query()
        ->where('user_id', $user->id)
        ->where('decision', RecoveryDecision::EXIT)
        ->first();

    expect($cancellation)->not->toBeNull();
    expect($cancellation->reason)->toBe(RecoveryDecision::REASON_STALE_AFTER_DEFERRAL);
    // Named, because "cancelled" without "by what" sends the operator back to
    // the logs the journey view exists to replace.
    expect($cancellation->context['trigger'])->toBe('marketing.feature_digest');
    expect($cancellation->context['held_by'])->toBe('contact_ceiling');
    expect($cancellation->context['max_deferral_days'])->toBe(7);
});

it('records a hold on a journey that has nothing to do with recovery', function () {
    // Journaling used to fire for recovery runs only, which meant the view
    // built to explain silence could explain it for one journey and not for
    // the other four. An operator asked why somebody got four emails on
    // Tuesday and none on Wednesday found nothing at all for Wednesday, and
    // nothing is indistinguishable from a bug.
    config()->set('email.contact_priority.max_deferral_days', 7);

    $user = User::factory()->create();
    priorityTemplate('lifecycle.promo');

    $promo = dueRunFor($user, 'marketing.feature_digest', 'lifecycle.promo');
    $promo->forceFill(['created_at' => now()->subDay()])->save();

    EmailMessage::factory()->create([
        'user_id' => $user->id,
        'to_email' => $user->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'initiation' => EmailMessage::INITIATION_PROACTIVE,
        'status' => EmailMessage::STATUS_DELIVERED,
        'created_at' => now()->subHour(),
    ]);

    app(EmailAutomationEngine::class)->tick();

    $hold = EmailJourneyEvent::query()
        ->where('user_id', $user->id)
        ->where('decision', RecoveryDecision::DEFER)
        ->first();

    expect($hold)->not->toBeNull();
    expect($hold->reason)->toBe(RecoveryDecision::REASON_CONTACT_LIMIT);
    expect($hold->context['trigger'])->toBe('marketing.feature_digest');
    expect($hold->context['template_key'])->toBe('lifecycle.promo');
    // This run has no recovery purpose and no stage, and saying so honestly is
    // the point: inventing one would file a promotion under a recovery journey.
    expect($hold->purpose)->toBeNull();
    expect($hold->stage)->toBeNull();
    expect($hold->next_eligible_at)->not->toBeNull();
});

it('ranks by the event that started the journey, not by its category', function () {
    // Two messages can share a category and be an account blocker and a
    // newsletter. Category answers a consent question; the trigger answers
    // what the recipient is blocked on.
    $priority = app(ContactPriority::class);

    expect($priority->forTrigger('user.email_unverified'))->toBe(ContactPriority::BLOCKER);
    expect($priority->forTrigger('user.no_form_created'))->toBe(ContactPriority::STAGE);
    expect($priority->forTrigger('form.no_responses'))->toBe(ContactPriority::STAGE);
    expect($priority->forTrigger('marketing.feature_digest'))->toBe(ContactPriority::DEFAULT);
    expect($priority->forTrigger(null))->toBe(ContactPriority::DEFAULT);
    expect($priority->forTrigger(''))->toBe(ContactPriority::DEFAULT);
});

it('does not rank the billing events, because they never queue for a slot', function () {
    // Every `subscription.*` trigger is reactive, and reactive mail is sent
    // rather than scheduled. Ranking one would be a promise made where it
    // cannot be kept: a customer whose card fails twice in a day must hear
    // about it twice, and a top rank still only wins the one slot.
    $priority = app(ContactPriority::class);
    $reactive = (array) config('email.reactive_triggers');

    foreach (['subscription.past_due', 'subscription.payment_recovered', 'subscription.started', 'subscription.cancelled'] as $trigger) {
        expect($reactive)->toContain($trigger);
        expect($priority->forTrigger($trigger))->toBe(ContactPriority::DEFAULT);
        expect($priority->competes(EmailMessage::INITIATION_REACTIVE))->toBeFalse();
    }
});

it('only puts proactive mail in the competition', function () {
    $priority = app(ContactPriority::class);

    expect($priority->competes(EmailMessage::INITIATION_PROACTIVE))->toBeTrue();
    expect($priority->competes(EmailMessage::INITIATION_REACTIVE))->toBeFalse();
    expect($priority->competes(EmailMessage::INITIATION_REQUESTED))->toBeFalse();
    expect($priority->competes(null))->toBeFalse();
});

it('refuses a deferral window shorter than a day', function () {
    config()->set('email.contact_priority.max_deferral_days', 0);

    expect(app(ContactPriority::class)->maxDeferralDays())->toBe(1);
});
