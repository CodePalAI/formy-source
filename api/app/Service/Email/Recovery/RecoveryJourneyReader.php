<?php

namespace App\Service\Email\Recovery;

use App\Models\Email\EmailJourneyEvent;
use App\Models\Email\EmailMessage;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use Illuminate\Support\Collection;

/**
 * One person's email story, assembled for reading.
 *
 * The console already has an excellent log of what was sent. The thing it could
 * never show is the far more common case: nothing was sent, and the operator
 * wants to know whether that was a bug, a deliberate hold, or simply a clock
 * that has not run out yet. Those three look identical from an empty log and
 * are three completely different conversations to have with a customer.
 *
 * So this reads three sources and interleaves them:
 *
 *   - The account's own milestones, derived from the account rather than
 *     remembered, so they are true for people who predate any of this.
 *   - Recorded decisions, which is where every "we did not send, because…"
 *     lives.
 *   - Real messages from the email ledger, which carry the delivery outcome
 *     that a decision cannot know at the time it is made.
 *
 * Nothing here invents history. A user who signed up before recovery existed
 * gets their real milestones, their real emails, and an honest statement that
 * no decision history exists — not a reconstruction of what today's rules would
 * have done to them last year.
 */
class RecoveryJourneyReader
{
    /**
     * Entry kinds, so the client can render each without parsing the payload.
     */
    public const KIND_MILESTONE = 'milestone';
    public const KIND_DECISION = 'decision';
    public const KIND_MESSAGE = 'message';

    /**
     * Why a journey might legitimately have no decisions in it.
     *
     * Distinguishing these is the whole point. "Recovery is switched off" and
     * "this account is older than recovery" and "they were never stuck" all
     * produce the same empty list, and an operator who cannot tell them apart
     * will escalate the wrong one.
     */
    public const ENROLMENT_ELIGIBLE = 'eligible';
    public const ENROLMENT_DISABLED = 'recovery_disabled';
    public const ENROLMENT_PREDATES_COHORT = 'predates_cohort';
    public const ENROLMENT_PAUSED = 'paused';
    public const ENROLMENT_COMPLETE = 'stage_complete';

    /**
     * How much history to assemble in one read.
     *
     * Bounded rather than paginated because a single person's recovery history
     * is small by construction — a handful of milestones, a few messages, and
     * collapsed decisions. If a journey ever exceeds this, that is a bug in the
     * collapsing worth seeing rather than a page to scroll.
     */
    public const LIMIT = 200;

    public function __construct(
        private readonly RecoveryStateResolver $resolver,
        private readonly RecoveryPolicy $policy,
        private readonly RecoveryGate $gate,
        private readonly RecoveryJourneyRecorder $recorder,
        private readonly RecoveryContactCoordinator $contacts,
    ) {
    }

    /**
     * @return array<string, mixed>
     */
    public function read(User $user, int $limit = self::LIMIT): array
    {
        $state = $this->resolver->resolve($user);
        $milestones = $this->milestones($user);

        $decisions = $this->recorder->historyFor($user, $limit);
        $messages = $this->messages($user, $limit);

        return [
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'created_at' => $user->created_at?->toIso8601String(),
                'recovery_paused_at' => $user->email_recovery_paused_at?->toIso8601String(),
                'recovery_paused_reason' => $user->email_recovery_paused_reason,
            ],
            'state' => $state->toArray(),
            'milestones' => $milestones,
            'next' => $this->next($user, $state),
            'enrolment' => $this->enrolment($user, $state),
            'timeline' => $this->timeline($milestones, $decisions, $messages, $limit),
            'counts' => [
                'decisions' => $decisions->count(),
                'messages' => $messages->count(),
                // Told separately from `decisions` so an empty timeline can say
                // "no decisions were ever recorded" rather than leaving the
                // reader to guess whether the filter ate them.
                'decision_history_available' => $decisions->isNotEmpty(),
            ],
            'truncated' => $decisions->count() >= $limit || $messages->count() >= $limit,
        ];
    }

    /**
     * The four facts that define onboarding, read from the account.
     *
     * Each is either a timestamp or null, and null genuinely means "has not
     * happened" — never "we did not record it". That is why these are queried
     * rather than stored: a stored milestone table would be empty for every
     * user who existed before it, and an empty cell that means two different
     * things is worse than no cell.
     *
     * @return array<string, mixed>
     */
    public function milestones(User $user): array
    {
        $forms = $user->forms()
            ->select(['id', 'title', 'visibility', 'published_at', 'created_at', 'creator_id'])
            ->orderBy('created_at')
            ->limit(50)
            ->get();

        $firstForm = $forms->first();

        $firstPublished = $forms
            ->filter(fn (Form $form) => $form->published_at !== null || $form->visibility === 'public')
            ->sortBy(fn (Form $form) => $form->published_at ?? $form->created_at)
            ->first();

        $firstResponse = $user->submissions()
            ->where('form_submissions.status', FormSubmission::STATUS_COMPLETED)
            ->orderBy('form_submissions.created_at')
            ->first();

        return [
            'registered_at' => $user->created_at?->toIso8601String(),
            'verified_at' => $user->email_verified_at?->toIso8601String(),
            'first_form_at' => $firstForm?->created_at?->toIso8601String(),
            'first_form_title' => $firstForm?->title,
            'first_published_at' => ($firstPublished?->published_at ?? $firstPublished?->created_at)?->toIso8601String(),
            'first_published_title' => $firstPublished?->title,
            'first_response_at' => $firstResponse?->created_at?->toIso8601String(),
            'form_count' => $forms->count(),
        ];
    }

    /**
     * What the scheduler would do next, and when — or why it will not.
     *
     * Uses the gate's preview, never its decide path: opening a journey view is
     * not a scheduling event, and filling somebody's history with the act of
     * reading their history is how a debugging tool becomes the thing that
     * needs debugging.
     *
     * @return array<string, mixed>
     */
    private function next(User $user, RecoveryState $state): array
    {
        $purpose = $state->purpose();

        if ($purpose === null) {
            return [
                'purpose' => null,
                'decision' => RecoveryDecision::SKIP,
                'reason' => RecoveryDecision::REASON_STAGE_COMPLETE,
                'next_eligible_at' => null,
                'remaining_allowance' => 0,
                'template_key' => null,
            ];
        }

        $decision = $this->gate->preview($user, $purpose);
        $used = $this->recorder->usedAllowanceFor($user, $purpose);
        $allowance = $this->policy->allowanceFor($purpose);
        $ordinal = min($used + 1, $allowance);
        $lastManual = $this->recorder->lastManualContactAt($user);

        return [
            'purpose' => $purpose->value,
            'decision' => $decision->decision,
            'reason' => $decision->reason,
            'next_eligible_at' => $decision->nextEligibleAt?->toIso8601String(),
            'eligible_at' => $state->eligibleAt($this->policy)?->toIso8601String(),
            'remaining_allowance' => max(0, $allowance - $used),
            'ordinal' => $ordinal,
            'template_key' => $this->policy->templateFor($purpose, $state->stage, $ordinal),
            'manual_hold_until' => $lastManual
                ?->copy()->addHours($this->policy->manualHoldHours())->toIso8601String(),
        ];
    }

    /**
     * Whether this person is subject to recovery at all, and if not, which of
     * the several unrelated reasons applies.
     *
     * @return array<string, mixed>
     */
    private function enrolment(User $user, RecoveryState $state): array
    {
        $reason = match (true) {
            ! $this->policy->enabled() => self::ENROLMENT_DISABLED,
            ! $this->policy->withinCohort($user->created_at) => self::ENROLMENT_PREDATES_COHORT,
            $user->isRecoveryPaused() => self::ENROLMENT_PAUSED,
            $state->stage->isComplete() => self::ENROLMENT_COMPLETE,
            default => self::ENROLMENT_ELIGIBLE,
        };

        return [
            'status' => $reason,
            'enrolled' => $reason === self::ENROLMENT_ELIGIBLE,
            'cohort_start' => $this->policy->cohortStart()?->toIso8601String(),
        ];
    }

    /**
     * @return Collection<int, EmailMessage>
     */
    private function messages(User $user, int $limit): Collection
    {
        return EmailMessage::query()
            ->where('user_id', $user->id)
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit($limit)
            ->get();
    }

    /**
     * Everything, newest first.
     *
     * Ordered by the moment each thing happened rather than grouped by kind,
     * because the question the view answers is "what happened to this person,
     * in order" — and a decision to hold is only legible next to the email it
     * held back.
     *
     * @param  array<string, mixed>  $milestones
     * @param  Collection<int, EmailJourneyEvent>  $decisions
     * @param  Collection<int, EmailMessage>  $messages
     * @return array<int, array<string, mixed>>
     */
    private function timeline(array $milestones, Collection $decisions, Collection $messages, int $limit): array
    {
        $entries = [];

        foreach ($this->milestoneEntries($milestones) as $entry) {
            $entries[] = $entry;
        }

        // Messages that a decision already points at are rendered inside that
        // decision. Listing them twice would make one email look like two.
        $claimed = $decisions->pluck('email_message_id')->filter()->all();

        foreach ($decisions as $decision) {
            $entries[] = $this->decisionEntry($decision);
        }

        foreach ($messages as $message) {
            if (in_array($message->id, $claimed, true)) {
                continue;
            }

            $entries[] = $this->messageEntry($message);
        }

        usort($entries, function (array $a, array $b) {
            $left = $a['occurred_at'] ?? '';
            $right = $b['occurred_at'] ?? '';

            return $right <=> $left;
        });

        return array_slice($entries, 0, $limit);
    }

    /**
     * @param  array<string, mixed>  $milestones
     * @return array<int, array<string, mixed>>
     */
    private function milestoneEntries(array $milestones): array
    {
        $map = [
            'registered' => [$milestones['registered_at'], null],
            'verified' => [$milestones['verified_at'], null],
            'first_form' => [$milestones['first_form_at'], $milestones['first_form_title']],
            'first_published' => [$milestones['first_published_at'], $milestones['first_published_title']],
            'first_response' => [$milestones['first_response_at'], null],
        ];

        $entries = [];

        foreach ($map as $key => [$at, $subject]) {
            if ($at === null) {
                continue;
            }

            $entries[] = [
                'kind' => self::KIND_MILESTONE,
                'id' => 'milestone:' . $key,
                'milestone' => $key,
                'subject' => $subject,
                'occurred_at' => $at,
            ];
        }

        return $entries;
    }

    /**
     * @return array<string, mixed>
     */
    private function decisionEntry(EmailJourneyEvent $event): array
    {
        return [
            'kind' => self::KIND_DECISION,
            'id' => 'decision:' . $event->id,
            'decision' => $event->decision,
            'reason' => $event->reason,
            'channel' => $event->channel,
            'purpose' => $event->purpose,
            'stage' => $event->stage,
            'ordinal' => $event->ordinal,
            'actor' => $event->actor ? ['id' => $event->actor->id, 'name' => $event->actor->name] : null,
            'automation' => $event->automation
                ? ['id' => $event->automation->id, 'key' => $event->automation->key, 'name' => $event->automation->name]
                : null,
            'message' => $event->message ? $this->messagePayload($event->message) : null,
            'next_eligible_at' => $event->next_eligible_at?->toIso8601String(),
            'occurred_at' => $event->occurred_at?->toIso8601String(),
            // A collapsed verdict states its span. "Held while they were
            // working, reconsidered 47 times over two hours" is one honest row;
            // 47 rows is a wall nobody reads.
            'last_occurred_at' => $event->last_occurred_at?->toIso8601String(),
            'repeat_count' => (int) $event->repeat_count,
            'context' => $event->context,
            'policy_version' => $event->policy_version,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function messageEntry(EmailMessage $message): array
    {
        return [
            'kind' => self::KIND_MESSAGE,
            'id' => 'message:' . $message->id,
            'occurred_at' => ($message->sent_at ?? $message->queued_at ?? $message->created_at)?->toIso8601String(),
            'message' => $this->messagePayload($message),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function messagePayload(EmailMessage $message): array
    {
        return [
                'id' => $message->id,
                'uuid' => $message->uuid,
                'subject' => $message->subject,
                'template_key' => $message->template_key,
                'category' => $message->category,
                'status' => $message->status,
                'to_email' => $message->to_email,
                'error' => $message->error,
                'suppression_reason' => $message->suppression_reason,
                'open_count' => (int) $message->open_count,
                'click_count' => (int) $message->click_count,
                'queued_at' => $message->queued_at?->toIso8601String(),
                'sent_at' => $message->sent_at?->toIso8601String(),
                'delivered_at' => $message->delivered_at?->toIso8601String(),
                'first_opened_at' => $message->first_opened_at?->toIso8601String(),
                'bounced_at' => $message->bounced_at?->toIso8601String(),
                'failed_at' => $message->failed_at?->toIso8601String(),
            ];
    }
}
