<?php

namespace App\Service\Email\Recovery;

use App\Models\Email\EmailAutomationRun;
use App\Models\EmailVerificationEvent;
use App\Models\User;
use App\Service\Auth\EmailVerificationSender;
use Illuminate\Support\Carbon;

/**
 * Decides, at the moment of delivery, whether this person should receive this
 * recovery email right now.
 *
 * Every check here is a re-check. The run was opened minutes or days ago on the
 * strength of a fact that may no longer be true, and the entire value of a
 * scheduled nudge is that it can be called off by the thing it was nudging
 * about. Asking again at the last possible moment is the whole design.
 *
 * The three answers are not interchangeable, and choosing between them is most
 * of the work:
 *
 *   EXIT is for facts that will not change back. They built the form. They are
 *   past the window. They unsubscribed. Keeping the run alive would be a lie
 *   about what is still going to happen.
 *
 *   DEFER is for facts that will. They are typing right now; the ceiling resets
 *   tomorrow; an admin wrote to them an hour ago. The run stays alive and asks
 *   again later.
 *
 *   SKIP is for this message only. Somebody already said this by hand.
 *
 * The engine's ordinary condition gate cannot express DEFER — a failed
 * condition terminates the run — which is precisely why this exists separately
 * rather than as a clever condition.
 */
class RecoveryGate
{
    public function __construct(
        private readonly RecoveryPolicy $policy,
        private readonly RecoveryStateResolver $resolver,
        private readonly RecoveryContactCoordinator $contacts,
        private readonly RecoveryJourneyRecorder $recorder,
    ) {
    }

    /**
     * @param  RecoveryPurpose  $purpose  What this journey is trying to unstick.
     */
    public function decide(
        User $user,
        RecoveryPurpose $purpose,
        ?EmailAutomationRun $run = null,
        ?Carbon $now = null,
    ): RecoveryDecision {
        $now = $now?->copy() ?? now();
        $decision = $this->evaluate($user, $purpose, $now);

        // A send is recorded by whoever actually sends it, together with the
        // message id. Recording it here would put "sent" in the history for an
        // email that might still be refused a moment later, and the history is
        // the thing an operator trusts when a customer says they heard nothing.
        if (! $decision->isSend()) {
            $this->recorder->record($user, $decision, $run);
        }

        return $decision;
    }

    /**
     * The same answer, without writing it down.
     *
     * The admin console asks what the scheduler would do so it can show it. A
     * question is not a decision, and recording one would fill a person's
     * history with entries produced by somebody opening a dialog.
     */
    public function preview(User $user, RecoveryPurpose $purpose, ?Carbon $now = null): RecoveryDecision
    {
        return $this->evaluate($user, $purpose, $now?->copy() ?? now());
    }

    private function evaluate(User $user, RecoveryPurpose $purpose, Carbon $now): RecoveryDecision
    {
        $state = $this->resolver->resolve($user);
        $stage = $state->stage;

        // Terminal checks first, cheapest and most decisive. Each one is a
        // reason the rest of the questions no longer matter.

        if (! $this->policy->withinCohort($user->created_at)) {
            return RecoveryDecision::exit(RecoveryDecision::REASON_OUTSIDE_COHORT, $purpose, $stage);
        }

        if (! $this->policy->withinOnboardingWindow($user->created_at)) {
            // Somebody who has been signed up for a month and never built a
            // form has made a decision. Continuing to remind them is not help,
            // it is nagging, and it is the fastest way to be marked as spam.
            return RecoveryDecision::exit(RecoveryDecision::REASON_WINDOW_EXPIRED, $purpose, $stage);
        }

        if (! $this->resolver->isContactable($user)) {
            return RecoveryDecision::exit(RecoveryDecision::REASON_ACCOUNT_INELIGIBLE, $purpose, $stage);
        }

        if ($user->isRecoveryPaused()) {
            return RecoveryDecision::exit(RecoveryDecision::REASON_USER_PAUSED, $purpose, $stage);
        }

        if ($stage->isComplete()) {
            return RecoveryDecision::exit(RecoveryDecision::REASON_STAGE_COMPLETE, $purpose, $stage);
        }

        // They moved on. This is the check the whole feature is judged by: an
        // email asking somebody to do the thing they already did is worse than
        // no email at all.
        if ($stage->purpose() !== $purpose) {
            return RecoveryDecision::exit(RecoveryDecision::REASON_STAGE_ADVANCED, $purpose, $stage);
        }

        // Temporary holds. The run survives all of these.

        if (! $this->policy->enabled()) {
            // Held rather than closed. The feature being off is an operator's
            // decision about today, not a statement about this person, and
            // closing runs would mean switching it back on starts everyone from
            // nothing. The window check above keeps this from waiting forever.
            return RecoveryDecision::defer(
                RecoveryDecision::REASON_RECOVERY_DISABLED,
                $this->policy->nextAttemptAt($now),
                $purpose,
                $stage,
            );
        }

        if (! $state->isDue($this->policy, $now)) {
            return RecoveryDecision::defer(
                RecoveryDecision::REASON_NOT_DUE,
                $state->eligibleAt($this->policy),
                $purpose,
                $stage,
            );
        }

        if ($this->resolver->isActiveNow($user, $this->policy, $now)) {
            // They are in the product right now. An email telling them how to
            // start is, at best, noise arriving while they are already doing it.
            //
            // Two reasons, one behaviour. When the answer rests on the
            // throttled request signal rather than a real presence ping we are
            // inferring, and saying so is the difference between an operator
            // trusting this view and an operator second-guessing it.
            return RecoveryDecision::defer(
                $this->resolver->activityIsInferred($user)
                    ? RecoveryDecision::REASON_PRESENCE_UNKNOWN
                    : RecoveryDecision::REASON_USER_ACTIVE,
                $this->policy->nextAttemptAt($now),
                $purpose,
                $stage,
            );
        }

        if ($resend = $this->recentVerificationRequestAt($user, $purpose, $now)) {
            // They pressed "send it again" in the app a moment ago and have a
            // fresh link sitting in their inbox. Ours would be the second
            // email about the same thing, and would read as two systems that
            // are not talking to each other.
            return RecoveryDecision::defer(
                RecoveryDecision::REASON_RECENT_VERIFICATION_RESEND,
                $resend,
                $purpose,
                $stage,
            );
        }

        if ($hold = $this->manualHoldUntil($user, $now)) {
            return RecoveryDecision::defer(
                RecoveryDecision::REASON_MANUAL_HOLD,
                $hold,
                $purpose,
                $stage,
            );
        }

        if ($limit = $this->contactCeilingHit($user, $now)) {
            return RecoveryDecision::defer(
                RecoveryDecision::REASON_CONTACT_LIMIT,
                $limit,
                $purpose,
                $stage,
                context: ['detail' => 'rolling ceiling'],
            );
        }

        $ordinal = $this->contacts->nextOrdinal($user, $purpose);

        if ($ordinal === null) {
            // Every message for this purpose has been used — by the scheduler,
            // by an admin, or by a mix of the two. There is nothing left to say.
            return RecoveryDecision::exit(RecoveryDecision::REASON_ALLOWANCE_EXHAUSTED, $purpose, $stage);
        }

        return RecoveryDecision::send($purpose, $stage, $ordinal);
    }

    /**
     * When the quiet period after a self-requested verification link lifts.
     *
     * Deliberately ignores {@see EmailVerificationSender::SOURCE_REGISTRATION}.
     * That is the automatic email at signup, and the verification delay is
     * measured from it — treating it as a resend would postpone every first
     * reminder by the grace period and quietly undo the agreed timing.
     */
    private function recentVerificationRequestAt(User $user, RecoveryPurpose $purpose, Carbon $now): ?Carbon
    {
        if ($purpose !== RecoveryPurpose::VerifyEmail) {
            return null;
        }

        $grace = $this->policy->verificationResendGraceMinutes();

        if ($grace <= 0) {
            return null;
        }

        $last = EmailVerificationEvent::query()
            ->where('user_id', $user->getKey())
            ->where('event_type', EmailVerificationEvent::REQUESTED)
            ->where(function ($query) {
                // Written out rather than `!=` because the column is nullable
                // and SQL would quietly drop the null rows. An unlabelled send
                // still means somebody has a fresh link in their inbox, which
                // is the thing this check is about.
                $query->whereNull('source')
                    ->orWhere('source', '!=', EmailVerificationSender::SOURCE_REGISTRATION);
            })
            ->where('occurred_at', '>=', $now->copy()->subMinutes($grace))
            ->max('occurred_at');

        if ($last === null) {
            return null;
        }

        return Carbon::parse($last)->addMinutes($grace);
    }

    /**
     * When the hold from a human's message lifts, or null if there is none.
     *
     * A person who has just had a real email from a real admin should not get
     * an automated one an hour later, whatever it says. The admin's message is
     * better than anything the scheduler was going to send.
     */
    private function manualHoldUntil(User $user, Carbon $now): ?Carbon
    {
        $hours = $this->policy->manualHoldHours();

        if ($hours <= 0) {
            return null;
        }

        $last = $this->contacts->lastManualContactAt($user);

        if ($last === null) {
            return null;
        }

        $until = $last->copy()->addHours($hours);

        return $until->isAfter($now) ? $until : null;
    }

    /**
     * When the rolling contact ceiling next has room, or null if it has room
     * now.
     *
     * Two windows, both rolling rather than calendar-aligned. A calendar day
     * would let two emails land eight hours apart either side of midnight and
     * still call it one a day.
     */
    private function contactCeilingHit(User $user, Carbon $now): ?Carbon
    {
        $daily = $this->contacts->contactsSince($user, $now->copy()->subDay());

        if ($daily >= $this->policy->maxPerDay()) {
            return $now->copy()->addDay();
        }

        $weekly = $this->contacts->contactsSince($user, $now->copy()->subWeek());

        if ($weekly >= $this->policy->maxPerWeek()) {
            return $now->copy()->addDay();
        }

        return null;
    }
}
