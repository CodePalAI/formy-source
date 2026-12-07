<?php

namespace App\Service\Email;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailHoldoutAssignment;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailRecoveryContact;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\Recovery\RecoveryContactCoordinator;
use App\Service\Email\Recovery\RecoveryDecision;
use App\Service\Email\Recovery\RecoveryGate;
use App\Service\Email\Recovery\RecoveryJourneyRecorder;
use App\Service\Email\Recovery\RecoveryPolicy;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Walks a run through its steps.
 *
 * The engine is deliberately dull. Everything interesting — who qualifies,
 * whether it is still true, when it is acceptable to send — lives in the
 * sweeps, the condition registry and the contact policy respectively. What is
 * left here is bookkeeping, and bookkeeping is what you want to be boring.
 *
 * Two properties it must hold, both of which Make.com lacks:
 *
 *  - **Workers cannot take the same step.** The run stays locked until the
 *    step succeeds, defers, or records a recoverable failure.
 *  - **A failure ends one run, not the sweep.** One customer's broken data
 *    must not stop the other four hundred from being processed.
 */
class EmailAutomationEngine
{
    /**
     * The journey goals a template can adapt to, and the delivery flag that
     * says the person already reached each one.
     */
    private const GOAL_FLAGS = [
        'form.created' => 'user.has_forms',
    ];

    public function __construct(
        private readonly TemplateMailer $mailer,
        private readonly EmailConditionRegistry $conditions,
        private readonly EmailMessageRecorder $recorder,
        private readonly EmailDeliverabilityGuard $deliverability,
        private readonly EmailContextBuilder $contexts,
        private readonly ContactPolicy $contactPolicy,
        private readonly ContactPriority $contactPriority,
        private readonly RecoveryGate $recoveryGate,
        private readonly RecoveryContactCoordinator $recoveryContacts,
        private readonly RecoveryJourneyRecorder $recoveryJournal,
        private readonly RecoveryPolicy $recoveryPolicy,
    ) {
    }

    /**
     * Process every run that is due.
     *
     * @return array{processed: int, failed: int}
     */
    public function tick(int $limit = 500): array
    {
        $processed = 0;
        $failed = 0;

        $runs = EmailAutomationRun::query()
            ->due()
            ->whereHas('automation', fn ($query) => $query->enrolling())
            ->with('automation')
            ->orderBy('next_run_at')
            ->limit($limit)
            ->get()
            // Re-ordered after the fetch, not in SQL, because the batch is the
            // competition set: the ceiling grants at most one slot per person
            // per cooldown, and whoever reaches `reserve()` first inside this
            // loop takes it. Ordering by schedule alone hands that slot to the
            // journey that happened to be enrolled earliest, which is how a
            // promotion silences an account blocker for a day.
            //
            // The limit stays on `next_run_at` so the oldest work is still what
            // gets picked up; only the order of what was picked changes.
            ->sortBy([
                fn (EmailAutomationRun $a, EmailAutomationRun $b) => $this->priorityOf($a) <=> $this->priorityOf($b),
                fn (EmailAutomationRun $a, EmailAutomationRun $b) => $a->next_run_at <=> $b->next_run_at,
            ])
            ->values();

        foreach ($runs as $run) {
            try {
                $this->advance($run);
                if ($run->status === EmailAutomationRun::STATUS_FAILED) {
                    $failed++;
                } else {
                    $processed++;
                }
            } catch (Throwable $e) {
                $failed++;
                $this->fail($run, $e);
            }
        }

        return ['processed' => $processed, 'failed' => $failed];
    }

    /**
     * Run steps until the run is waiting on something or finished.
     *
     * Loops rather than doing one step per tick so a journey of
     * condition → send → wait resolves in a single pass. Bounded because a
     * malformed automation with a zero-minute wait would otherwise spin.
     */
    public function advance(EmailAutomationRun $run): void
    {
        if (! $run->isActive()) {
            return;
        }

        for ($guard = 0; $guard < 50; $guard++) {
            if (! $this->advanceStep($run) || ! $run->isActive()) {
                return;
            }
        }

        Log::warning('Email automation run exceeded its step budget', [
            'run_id' => $run->id,
            'automation' => $run->automation?->key,
        ]);
    }

    /**
     * Lock the definition before the run, as enrollment and admin mutations do.
     * A lost claim stops this worker; only a locked, due run can be completed.
     */
    private function advanceStep(EmailAutomationRun $run): bool
    {
        return DB::transaction(function () use ($run) {
            $automation = EmailAutomation::query()
                ->enrolling()
                ->whereKey($run->email_automation_id)
                ->sharedLock()
                ->first();

            if ($automation === null) {
                return false;
            }

            $current = EmailAutomationRun::query()
                ->due()
                ->whereKey($run->id)
                ->where('current_position', $run->current_position)
                ->lockForUpdate()
                ->first();

            if ($current === null) {
                return false;
            }

            $run->setRawAttributes($current->getAttributes(), true);
            $run->setRelations(['automation' => $automation]);
            $step = $automation->steps()
                ->where('position', '>=', $run->current_position)
                ->first();

            if ($step === null) {
                $run->finish(EmailAutomationRun::STATUS_COMPLETED);

                return false;
            }

            try {
                // A savepoint keeps a failed SQL statement from poisoning the
                // enclosing transaction on PostgreSQL, while retaining the run
                // lock until its failure has been recorded.
                return DB::transaction(function () use ($run, $step) {
                    $run->current_position = $step->position + 1;
                    $run->save();

                    return $this->execute($run, $step);
                });
            } catch (Throwable $e) {
                $run->refresh();
                $run->current_position = $step->position;
                $this->fail($run, $e);

                return false;
            }
        });
    }

    /**
     * @return bool  Whether to continue to the next step.
     */
    private function execute(EmailAutomationRun $run, EmailAutomationStep $step): bool
    {
        return match ($step->type) {
            EmailAutomationStep::TYPE_WAIT => $this->wait($run, $step),
            EmailAutomationStep::TYPE_CONDITION => $this->condition($run, $step),
            EmailAutomationStep::TYPE_SEND => $this->send($run, $step),
            EmailAutomationStep::TYPE_EXIT => $this->exit($run),
            default => true,
        };
    }

    private function wait(EmailAutomationRun $run, EmailAutomationStep $step): bool
    {
        $run->next_run_at = now()->addMinutes(max(0, (int) $step->wait_minutes));
        $run->save();

        return false;
    }

    private function condition(EmailAutomationRun $run, EmailAutomationStep $step): bool
    {
        $failed = $this->conditions->firstFailing($step->conditions ?? [], $run);

        if ($failed === null) {
            return true;
        }

        // A failed gate ends the journey rather than skipping to the next step.
        // "Only continue if they still have not verified" means the person who
        // verified is done with this journey, not due for its later steps.
        return $this->exitOnCondition($run, $step, $failed);
    }

    /**
     * End a run whose condition no longer holds, and say which one.
     *
     * The exit reason on the run stays `condition:<position>`, which the
     * funnel and the automation screen already read. The journal row is for
     * the person reading one user's history, who needs "their notification
     * already told them", not a step number.
     */
    private function exitOnCondition(EmailAutomationRun $run, EmailAutomationStep $step, string $condition): bool
    {
        $run->finish(EmailAutomationRun::STATUS_EXITED, 'condition:'.$step->position);

        $user = $run->user ?? $run->loadMissing('user')->user;

        if ($user !== null) {
            $this->recoveryJournal->record(
                $user,
                RecoveryDecision::exit(
                    EmailConditionRegistry::reasonFor($condition),
                    context: array_filter([
                        'condition' => $condition,
                        'trigger' => $run->automation?->trigger_event,
                        'template_key' => $step->template_key,
                        // A simulation stops for the same reasons a real run
                        // does; said so, so nobody goes looking for the email.
                        'shadow' => $run->is_shadow ? true : null,
                    ], fn ($value) => $value !== null && $value !== ''),
                ),
                $run,
            );
        }

        return false;
    }

    private function exit(EmailAutomationRun $run): bool
    {
        $run->finish(EmailAutomationRun::STATUS_EXITED, 'step');

        return false;
    }

    private function send(EmailAutomationRun $run, EmailAutomationStep $step): bool
    {
        $template = $step->template();

        if ($template === null || $template->status !== EmailTemplate::STATUS_ACTIVE) {
            // This used to skip the step and carry on, on the reasoning that
            // the rest of the journey was still worth running. That reasoning
            // was wrong in the way that matters: the run then *completed*, the
            // funnel counted the step as reached, and the only trace was a
            // warning in the log. A journey whose email cannot be sent has not
            // succeeded, and the operator has no way to find out.
            //
            // Failing it is recoverable — the template can be restored and the
            // run retried — and, unlike the silence,
            // it is visible on the automation screen.
            Log::error('Email automation step has no active template', [
                'run_id' => $run->id,
                'automation' => $run->automation?->key,
                'template_key' => $step->template_key,
            ]);

            $run->current_position = $step->position;
            $run->finish(
                EmailAutomationRun::STATUS_FAILED,
                'template_unavailable:'.($step->template_key ?? 'none'),
            );

            return false;
        }

        // Conditions on a send step are the re-check that makes a delayed email
        // trustworthy: the decision to send is made now, not when the run began.
        $failed = $this->conditions->firstFailing($step->conditions ?? [], $run);

        if ($failed !== null) {
            return $this->exitOnCondition($run, $step, $failed);
        }

        // The recovery rules, for the journeys that have them. Kept out of the
        // condition system deliberately: a failed condition ends the run, and
        // most of the reasons to hold a nudge — they are typing right now, an
        // admin just wrote to them, the daily ceiling is full — are reasons to
        // wait, not reasons to give up on somebody who is still stuck.
        $recoveryDecision = null;

        if ($run->automation->isRecovery()) {
            $recoveryDecision = $this->recoveryDecision($run, $step);

            if ($recoveryDecision === null || ! $recoveryDecision->isSend()) {
                return false;
            }

            $template = $this->recoveryTemplate($template, $recoveryDecision, $run);
        }

        // The automation's own quiet hours, if it set any. These have to govern
        // *both* halves of the decision — whether to hold, and when to retry.
        // Honouring them in only one place is worse than ignoring them: a
        // narrower custom window blocks on the global rule but computes a retry
        // of "now", so the run is re-attempted every scheduler tick all night
        // and still does not send until the global window opens.
        $quietHours = $run->automation->quiet_hours ?? [];

        $recipient = $run->user ?? $run->loadMissing('user')->user;
        $initiation = $this->initiationFor($run->automation?->trigger_event);

        // One question, asked once. The send window and the contact ceiling
        // used to be two consecutive blocks here, and this was the only place
        // in the product that asked either of them — which is exactly why both
        // were trivially bypassed by every direct `notify()` elsewhere.
        //
        // Asked, not claimed. The slot is taken further down, immediately
        // before the send, because everything between here and there can still
        // decide not to send — a shadow run, a tripped deliverability breaker —
        // and a claim taken here would spend a real person's daily budget on a
        // simulation.
        //
        // Held, never dropped. Somebody who is over budget this week has not
        // stopped being stuck, and a dunning notice that came due on a Saturday
        // still has to arrive.
        $policy = $this->contactPolicy->decide(
            $recipient,
            $template->category,
            $initiation,
            windowOverrides: $quietHours,
            // A reactive run reaching this line within minutes of the thing it
            // answers skips quiet hours; one held past that point does not.
            triggeredAt: $this->freshnessAnchor($run),
        );

        if (! $policy->allowed) {
            // A run that has been losing this argument since long before the
            // thing it wants to talk about stopped being true should stop
            // asking. Recovery is exempt: its journeys are cohort-bounded and
            // its own gate decides when a stage has passed, so a second,
            // blunter expiry here would only pre-empt it.
            if ($recoveryDecision === null
                && $this->isStaleAfterDeferral($run, $initiation, $policy->retryAt)) {
                return $this->giveUpAfterDeferral($run, $step, $recipient, $policy->reason);
            }

            $run->current_position = $step->position;
            $run->next_run_at = $policy->retryAt;
            $run->save();

            // Every hold is recorded, not just recovery's.
            //
            // This used to fire only for recovery runs, which meant the one
            // view built to explain silence could explain it for one journey
            // and not for the other four. An operator asked why somebody got
            // four emails on Tuesday and none on Wednesday found nothing at
            // all for Wednesday — and nothing is indistinguishable from a bug.
            //
            // Purpose and stage stay null for a non-recovery run because it
            // genuinely has neither; the journey's own name comes from the
            // automation the row already points at.
            if ($run->user !== null) {
                $byCeiling = $policy->reason === 'contact_ceiling';

                $this->recoveryJournal->record(
                    $run->user,
                    RecoveryDecision::defer(
                        $byCeiling
                            ? RecoveryDecision::REASON_CONTACT_LIMIT
                            : RecoveryDecision::REASON_SEND_WINDOW,
                        $run->next_run_at,
                        $recoveryDecision?->purpose,
                        $recoveryDecision?->stage,
                        context: array_filter([
                            'detail' => $byCeiling ? 'global_contact_ceiling' : $policy->reason,
                            // What lost, so a reader can tell an arbitration
                            // loss from a closed window without cross-checking
                            // the automation table.
                            'trigger' => $run->automation?->trigger_event,
                            'template_key' => $step->template_key,
                        ], fn ($value) => $value !== null && $value !== ''),
                    ),
                    $run,
                );
            }

            Log::info('Email automation step deferred by the contact policy', [
                'run_id' => $run->id,
                'user_id' => $recipient?->id,
                'category' => $template->category,
                'initiation' => $initiation,
                'reason' => $policy->reason,
                'until' => $run->next_run_at?->toIso8601String(),
            ]);

            return false;
        }

        // The reputation breaker. Held the same way a closed window is held —
        // the run stays exactly where it is and is retried — because a paused
        // account is a temporary state, not a reason to drop somebody out of a
        // journey they are legitimately in.
        //
        // Unlike the window there is no computable reopening time: a human
        // decides when. Retrying on the next tick is the honest answer, and the
        // tick is cheap because the breaker's state is a cached read.
        if ($this->deferForBreaker($run, $step, $template)) {
            return false;
        }

        // A simulation cannot become a real send halfway through a wait when
        // an operator promotes its journey.
        if ($run->is_shadow || ! $run->automation->sends()) {
            $this->recordShadow($run, $step, $template);

            return true;
        }

        $run->load(['user', 'subject']);

        // Now claim it. `decide` above answered whether we may; this takes the
        // slot atomically so that two runs for the same person on one tick can
        // no longer both read a budget with room and both send — which is the
        // mechanism behind two near-identical emails a second apart, and no
        // amount of tuning the limits fixes it.
        //
        // A lost race is a deferral like any other, so a run that arrives a
        // moment late is rescheduled rather than dropped.
        $reservation = $this->contactPolicy->reserve(
            $recipient,
            $template->category,
            $initiation,
            windowOverrides: $quietHours,
            triggeredAt: $this->freshnessAnchor($run),
        );

        if (! $reservation->allowed) {
            // The same cutoff as the policy gate above, for the rarer case:
            // two of this person's journeys came due in the same tick and the
            // other one took the slot.
            if ($this->isStaleAfterDeferral($run, $initiation, $reservation->retryAt)) {
                return $this->giveUpAfterDeferral($run, $step, $recipient, 'contact_slot');
            }

            $run->current_position = $step->position;
            $run->next_run_at = $reservation->retryAt;
            $run->save();

            Log::info('Email automation step lost its contact slot', [
                'run_id' => $run->id,
                'user_id' => $recipient?->id,
                'until' => $run->next_run_at?->toIso8601String(),
            ]);

            return false;
        }

        // Recovery sends go through the slot so an admin and the scheduler
        // cannot both send the same person the same nudge. Everything else
        // sends the way it always has.
        if ($recoveryDecision !== null) {
            return $this->sendRecovery($run, $step, $template, $recoveryDecision, $reservation);
        }

        $data = $this->contexts->forDelivery($run);

        $handed = $this->mailer->send(
            template: $template,
            email: (string) $run->email,
            data: $data,
            user: $run->user,
            automationRunId: $run->id,
            initiation: $initiation,
            policyCheck: $reservation->token,
        );

        if (! $handed) {
            // Nothing left. Keeping the slot would silence this person for a
            // day over an email they never received.
            $this->contactPolicy->release($recipient);

            if ($this->deferForBreaker($run, $step, $template)) {
                return false;
            }

            return true;
        }

        $this->recordGoalReachedVariant($run, $step, $template, $data);

        return true;
    }

    /**
     * Say so when the person got the version for somebody already past the
     * journey's goal.
     *
     * A welcome held overnight reaches somebody who built their first form in
     * the meantime, and the template swaps "create your first form" for a link
     * to their forms. Without a note, an operator comparing two welcomes sees
     * different copy and no reason. Recorded only when the template actually
     * reads the goal's flag, so a template that cannot adapt never claims it
     * did.
     */
    private function recordGoalReachedVariant(
        EmailAutomationRun $run,
        EmailAutomationStep $step,
        EmailTemplate $template,
        array $data,
    ): void {
        $goal = $run->automation?->goal_event;
        $flag = self::GOAL_FLAGS[$goal] ?? null;

        if ($flag === null || $run->user === null || data_get($data, $flag) !== true) {
            return;
        }

        if (! str_contains((string) json_encode($template->content, JSON_UNESCAPED_UNICODE), $flag)) {
            return;
        }

        $message = EmailMessage::query()
            ->where('email_automation_run_id', $run->id)
            ->where('template_key', $template->key)
            ->latest('id')
            ->first();

        $this->recoveryJournal->record(
            $run->user,
            new RecoveryDecision(
                RecoveryDecision::SEND,
                RecoveryDecision::REASON_GOAL_REACHED_VARIANT,
                context: array_filter([
                    'goal' => $goal,
                    'trigger' => $run->automation?->trigger_event,
                    'template_key' => $step->template_key,
                ], fn ($value) => $value !== null && $value !== ''),
            ),
            $run,
            message: $message,
        );
    }

    /**
     * Ask the recovery rules whether this person should hear from us now.
     *
     * A DEFER reschedules the run without advancing it, which is the behaviour
     * the ordinary condition gate cannot provide. An EXIT closes it. Returns
     * null when the journey is tagged for recovery but we cannot tell who it is
     * about, which is a misconfiguration rather than a decision.
     */
    private function recoveryDecision(
        EmailAutomationRun $run,
        EmailAutomationStep $step,
    ): ?RecoveryDecision {
        $purpose = $run->automation->recoveryPurpose();
        $user = $run->user ?? $run->loadMissing('user')->user;

        if ($purpose === null || $user === null) {
            Log::warning('Recovery journey has no purpose or no user', [
                'run_id' => $run->id,
                'automation' => $run->automation?->key,
            ]);

            $run->finish(EmailAutomationRun::STATUS_FAILED, 'recovery_misconfigured');

            return null;
        }

        $decision = $this->recoveryGate->decide($user, $purpose, $run);

        if ($decision->isSend()) {
            return $decision;
        }

        if ($decision->isDefer()) {
            $run->current_position = $step->position;
            $run->next_run_at = $decision->nextEligibleAt ?? now()->addMinutes(5);
            $run->save();

            return $decision;
        }

        // EXIT and SKIP both end this run. They differ in what they mean, and
        // the difference is already recorded on the journey; the run itself has
        // nowhere else to go either way.
        $run->finish(EmailAutomationRun::STATUS_EXITED, 'recovery:'.$decision->reason);

        return $decision;
    }

    /**
     * Swap in the message this user's actual stage calls for.
     *
     * A recovery step names one template, but the two form stages share a
     * purpose and need opposite advice, and a user can publish their draft
     * between the first message and the second. Resolving the template here —
     * after the gate has read the live stage — is what lets the follow-up
     * change its mind without restarting the sequence.
     *
     * Conservative on every count: an unknown, inactive or differently
     * triggered variant leaves the step's own template in place, because the
     * declared one is the pairing `email:bootstrap` verified.
     */
    private function recoveryTemplate(
        EmailTemplate $declared,
        RecoveryDecision $decision,
        EmailAutomationRun $run,
    ): EmailTemplate {
        if ($decision->stage === null) {
            return $declared;
        }

        $key = $this->recoveryPolicy->templateFor($decision->purpose, $decision->stage, $decision->ordinal);

        if ($key === null || $key === $declared->key) {
            return $declared;
        }

        $variant = EmailTemplate::query()->where('key', $key)->first();

        if ($variant === null
            || $variant->status !== EmailTemplate::STATUS_ACTIVE
            || $variant->trigger_key !== $declared->trigger_key) {
            Log::warning('Recovery stage variant unavailable; sending the declared template', [
                'run_id' => $run->id,
                'declared' => $declared->key,
                'variant' => $key,
                'stage' => $decision->stage->value,
            ]);

            return $declared;
        }

        return $variant;
    }

    /**
     * Send a recovery email under a reserved slot.
     */
    private function sendRecovery(
        EmailAutomationRun $run,
        EmailAutomationStep $step,
        EmailTemplate $template,
        RecoveryDecision $decision,
        ContactPolicyDecision $reservation,
    ): bool {
        $user = $run->user;

        $contact = $this->recoveryContacts->reserve(
            user: $user,
            purpose: $decision->purpose,
            channel: EmailRecoveryContact::CHANNEL_AUTOMATIC,
            stage: $decision->stage,
            run: $run,
            step: $step,
            templateKey: $template->key,
        );

        if ($contact === null) {
            // Somebody claimed this message between the decision and here —
            // almost always an admin sending by hand a moment ago. Theirs is
            // the better message; this run steps aside rather than doubling it.
            $this->recoveryJournal->record(
                $user,
                RecoveryDecision::skip(
                    RecoveryDecision::REASON_REPLACED_BY_MANUAL,
                    $decision->purpose,
                    $decision->stage,
                    $decision->ordinal,
                ),
                $run,
            );

            $run->finish(EmailAutomationRun::STATUS_EXITED, 'recovery:'.RecoveryDecision::REASON_REPLACED_BY_MANUAL);

            // An admin's message is going instead of ours, so the slot this run
            // claimed a moment ago belongs to that message, not to a send that
            // is no longer happening.
            $this->contactPolicy->release($user);

            return false;
        }

        $outcome = $this->recoveryContacts->deliver(
            contact: $contact,
            template: $template,
            user: $user,
            data: $this->contexts->forDelivery($run),
            run: $run,
            initiation: EmailMessage::INITIATION_PROACTIVE,
            policyCheck: $reservation->token,
        );

        if (! $outcome->isAccepted()) {
            $this->contactPolicy->release($user);
        }

        if ($outcome->isRefused() && $this->deferForBreaker($run, $step, $template)) {
            $this->recoveryJournal->record(
                $user,
                RecoveryDecision::defer(
                    RecoveryDecision::REASON_DELIVERABILITY_PAUSED,
                    $run->next_run_at,
                    $decision->purpose,
                    $decision->stage,
                    $decision->ordinal,
                ),
                $run,
            );

            return false;
        }

        if ($outcome->isAccepted()) {
            $this->recoveryJournal->record($user, $decision, $run, message: $outcome->message);

            return true;
        }

        // Everything else -- refused outright, or handed over without a verdict
        // -- still has to appear. This is the case an operator is most likely
        // to be looking at, because it is the one where the customer says they
        // heard nothing and the ledger agrees with them. A blank history here
        // would send somebody hunting for a bug in the scheduler when the
        // answer is that the mailer said no.
        // The reason is one of the vocabulary the journey knows how to name;
        // the mailer's own wording rides along in the context. Putting a
        // provider string in the reason field would render as a raw token on
        // a screen whose whole purpose is to be readable.
        $this->recoveryJournal->record(
            $user,
            RecoveryDecision::skip(
                $outcome->isUncertain()
                    ? RecoveryDecision::REASON_HANDOFF_UNCERTAIN
                    : RecoveryDecision::REASON_DELIVERY_FAILED,
                $decision->purpose,
                $decision->stage,
                $decision->ordinal,
                context: ['detail' => $outcome->reason],
            ),
            $run,
            message: $outcome->message,
        );

        return true;
    }

    /**
     * Whether a journey's mail is something the recipient earned or something
     * we decided to send them.
     *
     * The trigger is the only honest evidence available: an automation that
     * fires on `form.published` is answering an action taken seconds earlier,
     * and one that fires on `user.no_form_created` is an interruption.
     *
     * An unknown or absent trigger is proactive, deliberately. A new journey
     * should arrive inside the budget and be granted an exemption on purpose,
     * not acquire one by being unrecognised.
     */
    private function initiationFor(?string $triggerEvent): string
    {
        // Defined on ContactPriority because the holdout needs the same answer,
        // and two copies of this rule is how essential mail eventually gets
        // rationed by something that only meant to ration a newsletter.
        return $this->contactPriority->initiationFor($triggerEvent);
    }

    /**
     * When the thing this run answers happened, for the send window's
     * fresh-reaction exemption, or null where the exemption cannot apply.
     *
     * Enrolment stands in for the trigger: the bus opens the run in the same
     * request as the event it reacts to, so the two are seconds apart.
     *
     * A recovery journey is enrolled by a reactive trigger too, but it exists
     * to nudge about what has *not* happened since. It is never the reply to
     * something the person just did, so it keeps the quiet hours as before.
     */
    private function freshnessAnchor(EmailAutomationRun $run): ?Carbon
    {
        if ($run->automation?->isRecovery()) {
            return null;
        }

        return $run->created_at;
    }

    /**
     * Where a run sits in the queue when several want the same slot.
     */
    private function priorityOf(EmailAutomationRun $run): int
    {
        return $this->contactPriority->forTrigger($run->automation?->trigger_event);
    }

    /**
     * Has this run been outranked for longer than it is worth waiting?
     *
     * Measured from enrolment rather than from the first deferral, because
     * enrolment is when the thing the message is about was true. A run held
     * since then has been describing a stale fact the whole time, whether it
     * lost once or twenty times.
     *
     * Only proactive mail can go stale this way. Reactive and requested mail is
     * never held by the ceiling, so this cannot fire for it.
     */
    private function isStaleAfterDeferral(
        EmailAutomationRun $run,
        ?string $initiation,
        ?Carbon $retryAt,
    ): bool {
        if (! $this->contactPriority->competes($initiation) || $run->created_at === null) {
            return false;
        }

        // Judged on when it would next be tried, not on now. A run whose next
        // attempt already falls past the cutoff will never get a useful turn,
        // and waiting for the cutoff to pass first buys nothing but one more
        // pointless wake-up.
        $deadline = $run->created_at->copy()->addDays($this->contactPriority->maxDeferralDays());

        return ($retryAt ?? now())->greaterThan($deadline);
    }

    /**
     * Close a run that has waited out its welcome.
     *
     * Losing a slot is normal; losing it indefinitely is not. Deferral with no
     * end is how a nudge about an unfinished draft arrives three weeks after
     * the person finished it — so the run exits, with a reason recorded, rather
     * than sitting in the queue accumulating staleness.
     */
    private function giveUpAfterDeferral(
        EmailAutomationRun $run,
        EmailAutomationStep $step,
        ?User $recipient,
        ?string $reason,
    ): bool {
        $run->current_position = $step->position;
        $run->finish(EmailAutomationRun::STATUS_EXITED, 'stale_after_deferral');

        // The cancellation, written down where somebody will look for it.
        //
        // This is the only stop in the system that is our decision rather than
        // a fact about the recipient, and until now it existed solely in the
        // application log. A customer asking why they never heard anything
        // about their draft form produced an operator finding no decision, no
        // message, and no reason — the exact shape of a bug, for behaviour
        // that is working as designed.
        if ($recipient !== null) {
            $this->recoveryJournal->record(
                $recipient,
                RecoveryDecision::exit(
                    RecoveryDecision::REASON_STALE_AFTER_DEFERRAL,
                    context: array_filter([
                        'held_by' => $reason,
                        'trigger' => $run->automation?->trigger_event,
                        'template_key' => $step->template_key,
                        'max_deferral_days' => $this->contactPriority->maxDeferralDays(),
                    ], fn ($value) => $value !== null && $value !== ''),
                ),
                $run,
            );
        }

        Log::info('Email automation run gave up after repeated deferral', [
            'run_id' => $run->id,
            'user_id' => $recipient?->id,
            'held_by' => $reason,
            'enrolled_at' => $run->created_at?->toIso8601String(),
            'max_deferral_days' => $this->contactPriority->maxDeferralDays(),
        ]);

        return false;
    }

    private function deferForBreaker(
        EmailAutomationRun $run,
        EmailAutomationStep $step,
        EmailTemplate $template,
    ): bool {
        $reason = $this->deliverability->blockReason($template->category);
        if ($reason === null) {
            return false;
        }

        $run->current_position = $step->position;
        $run->next_run_at = now()->addMinutes(5);
        $run->save();

        Log::warning('Email automation step held by the deliverability guard', [
            'run_id' => $run->id,
            'reason' => $reason,
        ]);

        return true;
    }

    /**
     * A shadow send: everything except handing it to the mailer.
     *
     * Writes the ledger row it would have written, so a week of shadow running
     * produces a recipient list that can be diffed against what Make.com
     * actually sent. Any divergence is a bug found before a customer sees it.
     */
    private function recordShadow(
        EmailAutomationRun $run,
        EmailAutomationStep $step,
        EmailTemplate $template,
    ): void {
        EmailMessage::query()->create([
            'template_key' => $template->key,
            'category' => $template->category,
            'status' => EmailMessage::STATUS_SHADOW,
            'to_email' => $run->email,
            'user_id' => $run->user_id,
            'email_automation_run_id' => $run->id,
            'subject' => $template->name,
            'locale' => $template->default_locale,
            'metadata' => [
                'automation' => $run->automation->key,
                'step' => $step->position,
                // Two very different things reach this line: a journey an
                // operator is trialling, and a live journey withheld from one
                // arm of a holdout. Reporting that cannot tell them apart will
                // count a dry run as evidence.
                'shadow_reason' => $run->holdout_cohort === EmailHoldoutAssignment::COHORT_HOLDOUT
                    ? 'holdout'
                    : 'automation_shadow',
            ],
            // Deterministic, so a shadow run replayed by a retried job does not
            // inflate the comparison it exists to make trustworthy.
            'dedupe_key' => 'shadow:'.$run->uuid.':'.$step->position,
        ]);
    }

    private function fail(EmailAutomationRun $run, Throwable $e): void
    {
        Log::error('Email automation run failed', [
            'run_id' => $run->id,
            'automation' => $run->automation?->key,
            'message' => $e->getMessage(),
        ]);

        $run->finish(EmailAutomationRun::STATUS_FAILED, mb_substr($e->getMessage(), 0, 191));
    }
}
