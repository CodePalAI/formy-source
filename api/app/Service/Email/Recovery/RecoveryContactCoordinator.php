<?php

namespace App\Service\Email\Recovery;

use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailRecoveryContact;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\TemplateMailer;
use App\Service\Email\TemplateSendOutcome;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Decides who gets to send a person their next recovery email, and records what
 * came of it.
 *
 * Two callers compete here: an operator clicking "send" on a stuck customer,
 * and the scheduler working through its queue. Both are right; together they
 * are a duplicate. The arbiter is a unique row per (user, purpose, ordinal) —
 * whoever inserts first owns the message, and the loser gets a constraint
 * violation it can explain rather than an email it should not have sent.
 *
 * Three properties are load-bearing:
 *
 *   The transaction is short. It inserts the claim and commits. Rendering and
 *   the transport handoff happen outside it, because holding a row lock across
 *   an SMTP conversation is how a slow mail server becomes a database incident.
 *
 *   A definite failure releases the slot. Nothing was sent, so nothing was
 *   spent, and the person should still get their message.
 *
 *   An uncertain handoff does not. It is held for a human, because both ways of
 *   guessing have a victim: release it and somebody gets two emails, keep it
 *   silently and somebody gets none.
 */
class RecoveryContactCoordinator
{
    /**
     * How long a claim may stay unresolved before the sweep takes it back.
     *
     * Long enough that a slow transport is never treated as a dead worker,
     * short enough that a worker killed mid-send does not lock somebody out of
     * their reminder for the rest of the onboarding window.
     */
    public const RECLAIM_AFTER_MINUTES = 15;

    public function __construct(
        private readonly RecoveryPolicy $policy,
        private readonly RecoveryJourneyRecorder $recorder,
        private readonly TemplateMailer $mailer,
    ) {
    }

    /**
     * Claim the next message in a purpose's sequence.
     *
     * Returns null when there is nothing to claim: the allowance is spent, or
     * somebody else got there first. The caller distinguishes the two through
     * {@see remainingAllowance()} — it matters, because one is "we are done
     * talking about this" and the other is "somebody else is handling it".
     */
    public function reserve(
        User $user,
        RecoveryPurpose $purpose,
        string $channel,
        ?RecoveryStage $stage = null,
        ?EmailAutomationRun $run = null,
        ?EmailAutomationStep $step = null,
        ?User $actor = null,
        ?string $requestKey = null,
        ?string $templateKey = null,
        array $context = [],
    ): ?EmailRecoveryContact {
        // An identical request that already succeeded is answered with its own
        // result rather than a second email. This is what makes a double-click
        // or a retried job safe.
        if ($requestKey !== null) {
            $existing = EmailRecoveryContact::query()->where('request_key', $requestKey)->first();

            if ($existing !== null) {
                return $existing;
            }
        }

        $ordinal = $this->nextOrdinal($user, $purpose);

        if ($ordinal === null) {
            return null;
        }

        try {
            return DB::transaction(function () use (
                $user,
                $purpose,
                $ordinal,
                $channel,
                $stage,
                $run,
                $step,
                $actor,
                $requestKey,
                $templateKey,
                $context
            ) {
                return EmailRecoveryContact::create([
                    'user_id' => $user->id,
                    'purpose' => $purpose->value,
                    'ordinal' => $ordinal,
                    'status' => EmailRecoveryContact::STATUS_RESERVED,
                    'channel' => $channel,
                    'request_key' => $requestKey,
                    'automation_run_id' => $run?->id,
                    'automation_step_id' => $step?->id,
                    'template_key' => $templateKey,
                    'stage' => $stage?->value,
                    'actor_id' => $actor?->id,
                    'reserved_at' => now(),
                    'context' => $context ?: null,
                ]);
            });
        } catch (QueryException $e) {
            // The unique index did its job. Somebody else owns this message.
            return null;
        }
    }

    /**
     * Send a claimed message and resolve the claim.
     *
     * The ledger row is opened before the handoff, not after. Two reasons: the
     * claim can reference it immediately, so a process that dies mid-send
     * leaves a reconcilable pair rather than an orphan; and it is what lets the
     * mailer read back a real verdict instead of assuming one.
     */
    public function deliver(
        EmailRecoveryContact $contact,
        EmailTemplate $template,
        User $user,
        array $data,
        ?string $locale = null,
        ?EmailAutomationRun $run = null,
        ?string $initiation = null,
        ?string $policyCheck = null,
    ): TemplateSendOutcome {
        $ledgerMessage = $this->openLedgerRow($contact, $template, $user, $run, $initiation);

        try {
            $outcome = $this->mailer->dispatch(
                template: $template,
                email: $user->email,
                data: $data,
                user: $user,
                locale: $locale,
                automationRunId: $run?->id,
                ledgerMessage: $ledgerMessage,
                initiation: $initiation,
                policyCheck: $policyCheck,
            );
        } catch (\Throwable $e) {
            // The render blew up, or something else did before the transport
            // was involved. Nothing was sent, so the slot goes back.
            $this->release($contact, RecoveryDecision::REASON_CONTEXT_MISSING);

            throw $e;
        }

        $this->resolve($contact, $outcome, $template);

        return $outcome;
    }

    /**
     * Apply a send's verdict to its claim.
     */
    public function resolve(
        EmailRecoveryContact $contact,
        TemplateSendOutcome $outcome,
        ?EmailTemplate $template = null,
    ): void {
        if ($outcome->isRefused()) {
            $this->release($contact, $outcome->reason ?? 'refused');

            return;
        }

        $contact->forceFill([
            'status' => $outcome->isAccepted()
                ? EmailRecoveryContact::STATUS_SENT
                : EmailRecoveryContact::STATUS_UNCERTAIN,
            'email_message_id' => $outcome->message?->id ?? $contact->email_message_id,
            'template_key' => $template?->key ?? $contact->template_key,
            'resolved_at' => now(),
            'failure_reason' => $outcome->isUncertain() ? $outcome->reason : null,
        ])->save();

        // An uncertain handoff is the one outcome a person has to look at, and
        // this is the only place that knows it happened. Recorded here so the
        // journey view can raise it rather than showing a message that appears
        // to have been sent and may not have been.
        if ($outcome->isUncertain()) {
            $user = $contact->user;

            if ($user !== null) {
                $this->recorder->record(
                    $user,
                    RecoveryDecision::attention(
                        RecoveryDecision::REASON_HANDOFF_UNCERTAIN,
                        $contact->purposeEnum(),
                        $contact->stageEnum(),
                        ['template_key' => $template?->key ?? $contact->template_key, 'detail' => $outcome->reason],
                    ),
                    run: $contact->run,
                    message: $outcome->message,
                );
            }
        }
    }

    /**
     * Give the slot back.
     *
     * Deleted rather than marked, so the unique index stays a plain one and the
     * next attempt can simply insert. The attempt is not lost — it is in the
     * journey history, which is where an operator looks for it.
     */
    public function release(EmailRecoveryContact $contact, string $reason): void
    {
        try {
            $contact->forceFill(['failure_reason' => $reason])->save();
            $contact->delete();
        } catch (\Throwable $e) {
            Log::warning('Could not release a recovery contact slot', [
                'contact_id' => $contact->id,
                'reason' => $reason,
                'error' => $e->getMessage(),
            ]);
        }
    }

    /**
     * Take back claims whose sender never came home.
     *
     * Called from the minute runner. A row still `reserved` after the reclaim
     * window belongs to a process that died between claiming and sending; every
     * healthy path resolves its own claim in seconds.
     */
    public function reclaimStale(?Carbon $now = null): int
    {
        $cutoff = ($now?->copy() ?? now())->subMinutes(self::RECLAIM_AFTER_MINUTES);

        $stale = EmailRecoveryContact::query()
            ->where('status', EmailRecoveryContact::STATUS_RESERVED)
            ->where('reserved_at', '<', $cutoff)
            ->limit(500)
            ->get();

        foreach ($stale as $contact) {
            $this->release($contact, 'reservation_expired');
        }

        return $stale->count();
    }

    /**
     * Which message in the sequence comes next, or null when the sequence is
     * finished.
     */
    public function nextOrdinal(User $user, RecoveryPurpose $purpose): ?int
    {
        $used = $this->usedOrdinals($user, $purpose);
        $allowance = $this->policy->allowanceFor($purpose);

        for ($ordinal = 1; $ordinal <= $allowance; $ordinal++) {
            if (! in_array($ordinal, $used, true)) {
                return $ordinal;
            }
        }

        return null;
    }

    public function remainingAllowance(User $user, RecoveryPurpose $purpose): int
    {
        return max(0, $this->policy->allowanceFor($purpose) - count($this->usedOrdinals($user, $purpose)));
    }

    /**
     * How many of this purpose's messages are claimed but not yet resolved.
     *
     * Deliberately not the same question as {@see remainingAllowance()}. A
     * reserved slot counts against the allowance — it must, or two senders
     * would race into one ordinal — but it has not been spent, and telling
     * somebody their budget is gone when nothing has actually been delivered
     * sends them looking for a problem that does not exist. This separates
     * "wait a moment" from "there is nothing left to send".
     */
    public function inFlightCount(User $user, RecoveryPurpose $purpose): int
    {
        return EmailRecoveryContact::query()
            ->forUser($user->id)
            ->where('purpose', $purpose->value)
            ->where('status', EmailRecoveryContact::STATUS_RESERVED)
            ->count();
    }

    /**
     * How many recovery emails this person has had in a window, across every
     * purpose. The input to the daily and weekly ceilings.
     */
    public function contactsSince(User $user, Carbon $since): int
    {
        return EmailRecoveryContact::query()
            ->forUser($user->id)
            ->consuming()
            ->where('created_at', '>=', $since)
            ->count();
    }

    /**
     * When a human last wrote to this person, whatever it was about.
     */
    public function lastManualContactAt(User $user): ?Carbon
    {
        $latest = EmailRecoveryContact::query()
            ->forUser($user->id)
            ->consuming()
            ->where('channel', EmailRecoveryContact::CHANNEL_MANUAL)
            ->max('created_at');

        return $latest === null ? null : Carbon::parse($latest);
    }

    /**
     * Everything ever sent to this person under the recovery rules, newest
     * first. Feeds the journey panel.
     *
     * @return \Illuminate\Support\Collection<int, EmailRecoveryContact>
     */
    public function historyFor(User $user)
    {
        return EmailRecoveryContact::query()
            ->forUser($user->id)
            ->with(['actor:id,name', 'message:id,uuid,subject,status,sent_at', 'run:id,email_automation_id'])
            ->orderByDesc('created_at')
            ->get();
    }

    /**
     * @return array<int, int>
     */
    private function usedOrdinals(User $user, RecoveryPurpose $purpose): array
    {
        return EmailRecoveryContact::query()
            ->forUser($user->id)
            ->consuming()
            ->where('purpose', $purpose->value)
            ->pluck('ordinal')
            ->map(fn ($ordinal) => (int) $ordinal)
            ->all();
    }

    /**
     * Open the ledger row this send will be recorded against.
     *
     * Mirrors what {@see \App\Listeners\Email\StampOutgoingEmail} would have
     * written, so a pre-stamped message is indistinguishable from any other on
     * the admin log. Returns null on failure rather than raising: a ledger we
     * cannot write is a reporting gap, not a reason to withhold the email.
     */
    private function openLedgerRow(
        EmailRecoveryContact $contact,
        EmailTemplate $template,
        User $user,
        ?EmailAutomationRun $run,
        ?string $initiation = null,
    ): ?EmailMessage {
        if (! config('email.ledger.enabled', true)) {
            return null;
        }

        try {
            $message = EmailMessage::create([
                'template_key' => $template->key,
                'mailable_class' => \App\Mail\Email\RenderedTemplateMail::class,
                'category' => $template->category,
                'initiation' => $initiation ?? EmailMessage::INITIATION_PROACTIVE,
                'status' => EmailMessage::STATUS_QUEUED,
                'to_email' => Str::lower(trim($user->email)),
                'to_name' => $user->name,
                'subject' => $template->subject,
                'user_id' => $user->id,
                'locale' => app()->getLocale(),
                'provider' => is_string(config('mail.default')) ? config('mail.default') : null,
                'email_automation_run_id' => $run?->id,
            ]);

            $contact->forceFill(['email_message_id' => $message->id])->save();

            return $message;
        } catch (\Throwable $e) {
            Log::warning('Could not pre-open a ledger row for a recovery send', [
                'contact_id' => $contact->id,
                'template' => $template->key,
                'error' => $e->getMessage(),
            ]);

            return null;
        }
    }
}
