<?php

namespace App\Service\Email\Recovery;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailJourneyEvent;
use App\Models\Email\EmailMessage;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Writes down what we decided, so somebody can read it later.
 *
 * Two rules govern everything here.
 *
 * The first is that recording must never be the reason a decision fails. This
 * sits beside the send path, and an exception thrown while writing history
 * would turn "we could not explain the email" into "we could not send the
 * email". Every write is wrapped; a failure is logged and swallowed.
 *
 * The second is that identical verdicts collapse. A run that is deferred every
 * five minutes because the person has a tab open is one fact — "held while they
 * were working, reconsidered 47 times" — not 47 facts, and a journey view that
 * renders it as 47 rows is a journey view nobody will read twice.
 */
class RecoveryJourneyRecorder
{
    /**
     * How far back to look for a matching verdict to collapse into.
     *
     * Bounded so the lookup stays on the (run, occurred_at) index and so a
     * verdict reached again a week later reads as a new event rather than
     * silently inflating an old one's counter.
     */
    private const COLLAPSE_WINDOW_HOURS = 48;

    public function __construct(private readonly RecoveryPolicy $policy)
    {
    }

    /**
     * Record an engine decision.
     */
    public function record(
        User $user,
        RecoveryDecision $decision,
        ?EmailAutomationRun $run = null,
        ?EmailAutomation $automation = null,
        ?EmailMessage $message = null,
    ): ?EmailJourneyEvent {
        return $this->write([
            'user_id' => $user->id,
            'automation_id' => $automation?->id ?? $run?->email_automation_id,
            'automation_run_id' => $run?->id,
            'email_message_id' => $message?->id,
            'purpose' => $decision->purpose?->value,
            'stage' => $decision->stage?->value,
            'ordinal' => $decision->ordinal,
            'decision' => $decision->decision,
            'reason' => $decision->reason,
            'channel' => EmailJourneyEvent::CHANNEL_AUTOMATIC,
            'next_eligible_at' => $decision->nextEligibleAt,
            'context' => $decision->context ?: null,
            'policy_version' => RecoveryPolicy::VERSION,
        ]);
    }

    /**
     * Record something a person did: a manual send, an operator pause.
     *
     * Never collapsed. Two admins emailing the same customer an hour apart is
     * exactly the thing the next admin needs to see, and folding it into a
     * counter would hide it.
     */
    public function recordManual(
        User $user,
        string $decisionType,
        ?string $reason,
        ?User $actor,
        ?RecoveryPurpose $purpose = null,
        ?RecoveryStage $stage = null,
        ?EmailMessage $message = null,
        ?int $ordinal = null,
        array $context = [],
    ): ?EmailJourneyEvent {
        return $this->write([
            'user_id' => $user->id,
            'email_message_id' => $message?->id,
            'purpose' => $purpose?->value,
            'stage' => $stage?->value,
            'ordinal' => $ordinal,
            'decision' => $decisionType,
            'reason' => $reason,
            'channel' => EmailJourneyEvent::CHANNEL_MANUAL,
            'actor_id' => $actor?->id,
            'context' => $context ?: null,
            'policy_version' => RecoveryPolicy::VERSION,
        ], collapse: false);
    }

    /**
     * One person's history, newest first.
     *
     * @return \Illuminate\Support\Collection<int, EmailJourneyEvent>
     */
    public function historyFor(User $user, int $limit = 100)
    {
        return EmailJourneyEvent::query()
            ->forUser($user->id)
            ->with(['automation:id,key,name', 'actor:id,name', 'message:id,uuid,subject,status,sent_at,template_key'])
            ->orderByDesc('occurred_at')
            ->orderByDesc('id')
            ->limit($limit)
            ->get();
    }

    /**
     * How many recovery emails actually reached this person since a given
     * moment. The input to the daily and weekly ceilings.
     *
     * Recovery only: another journey's send is journalled too when it needs
     * explaining (a welcome sent in its adapted version, say), and it has its
     * own budget in the contact ceiling.
     */
    public function sendCountSince(User $user, \DateTimeInterface $since): int
    {
        return EmailJourneyEvent::query()
            ->forUser($user->id)
            ->delivered()
            ->where(fn ($query) => $query
                ->whereNotNull('purpose')
                ->orWhere('channel', EmailJourneyEvent::CHANNEL_MANUAL))
            ->where('occurred_at', '>=', $since)
            ->count();
    }

    /**
     * How many messages a purpose has already used, from either channel.
     *
     * A manual send counts. That is the whole point of the slot model: an admin
     * who has already written to somebody about their empty form has used the
     * conversation, and the automatic follow-up must not repeat it in worse
     * words.
     */
    public function usedAllowanceFor(User $user, RecoveryPurpose $purpose): int
    {
        return EmailJourneyEvent::query()
            ->forUser($user->id)
            ->delivered()
            ->where('purpose', $purpose->value)
            ->count();
    }

    /**
     * The most recent manual contact, whatever it was about. Drives the hold.
     */
    public function lastManualContactAt(User $user): ?\Illuminate\Support\Carbon
    {
        $event = EmailJourneyEvent::query()
            ->forUser($user->id)
            ->where('channel', EmailJourneyEvent::CHANNEL_MANUAL)
            ->where('decision', RecoveryDecision::SEND)
            ->orderByDesc('occurred_at')
            ->first();

        return $event?->occurred_at;
    }

    /**
     * @param  array<string, mixed>  $attributes
     */
    private function write(array $attributes, bool $collapse = true): ?EmailJourneyEvent
    {
        try {
            return DB::transaction(function () use ($attributes, $collapse) {
                if ($collapse) {
                    $existing = $this->findCollapsible($attributes);

                    if ($existing !== null) {
                        $existing->forceFill([
                            'last_occurred_at' => now(),
                            'repeat_count' => $existing->repeat_count + 1,
                            'next_eligible_at' => $attributes['next_eligible_at'] ?? $existing->next_eligible_at,
                        ])->save();

                        return $existing;
                    }
                }

                $attributes['occurred_at'] ??= now();

                return EmailJourneyEvent::create($attributes);
            });
        } catch (\Throwable $e) {
            // See the class docblock: history is worth having, but not at the
            // price of the thing it describes.
            Log::warning('Failed to record recovery journey event', [
                'user_id' => $attributes['user_id'] ?? null,
                'decision' => $attributes['decision'] ?? null,
                'reason' => $attributes['reason'] ?? null,
                'error' => $e->getMessage(),
            ]);

            return null;
        }
    }

    /**
     * The most recent event for this run, if it is the same verdict.
     *
     * Only the *latest* row is a candidate. A defer that follows a send is a
     * new fact even though an identical defer exists further back, and merging
     * the two would reorder the history into something that never happened.
     *
     * @param  array<string, mixed>  $attributes
     */
    private function findCollapsible(array $attributes): ?EmailJourneyEvent
    {
        // Only repeated re-evaluations of a live run collapse. A decision with
        // no run behind it is a one-off statement about the account and has
        // nothing to merge into.
        if (empty($attributes['automation_run_id'])) {
            return null;
        }

        $latest = EmailJourneyEvent::query()
            ->where('automation_run_id', $attributes['automation_run_id'])
            ->where('occurred_at', '>=', now()->subHours(self::COLLAPSE_WINDOW_HOURS))
            ->orderByDesc('occurred_at')
            ->orderByDesc('id')
            ->lockForUpdate()
            ->first();

        if ($latest === null) {
            return null;
        }

        $same = $latest->decision === ($attributes['decision'] ?? null)
            && $latest->reason === ($attributes['reason'] ?? null)
            && $latest->ordinal === ($attributes['ordinal'] ?? null)
            && $latest->stage === ($attributes['stage'] ?? null)
            && $latest->channel === EmailJourneyEvent::CHANNEL_AUTOMATIC;

        // A send is never collapsed, whatever it matches. Two emails are two
        // emails.
        if ($same && $latest->decision === RecoveryDecision::SEND) {
            return null;
        }

        return $same ? $latest : null;
    }
}
