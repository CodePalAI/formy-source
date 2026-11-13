<?php

namespace App\Service\Email\Recovery;

use Illuminate\Support\Carbon;

/**
 * The answer to "should we email this person right now, and if not, why not?"
 *
 * Every field here exists to be shown to a human. The admin console's whole
 * promise is that a message which never arrived has a legible reason, and a
 * reason is only legible if it was recorded at the moment the decision was
 * made — reconstructing it later from today's state produces a plausible
 * story rather than the truth.
 *
 * The reason codes are machine-readable and translated in the panel, so the
 * Hebrew phrasing lives in the locale file rather than in the API.
 */
class RecoveryDecision
{
    /** Every guard passes. Send it. */
    public const SEND = 'send';

    /** Still the right message, but not yet. Try again later. */
    public const DEFER = 'defer';

    /** This slot is already accounted for. Move on without sending. */
    public const SKIP = 'skip';

    /** There is nothing left to say to this person on this subject. */
    public const EXIT = 'exit';

    /** A human needs to look at this. */
    public const ATTENTION = 'attention';

    // --- Reasons a decision is DEFER. All temporary. ---------------------

    /** The stage's waiting period has not elapsed. */
    public const REASON_NOT_DUE = 'not_due';

    /** They are using Formy at this moment. Interrupting would be absurd. */
    public const REASON_USER_ACTIVE = 'user_active';

    /**
     * We have no trustworthy presence signal yet.
     *
     * Held rather than sent: "we cannot tell whether they are mid-sentence in
     * the editor" is a reason to wait, not a reason to guess.
     */
    public const REASON_PRESENCE_UNKNOWN = 'presence_unknown';

    /** An admin emailed them; recovery stands down for the hold period. */
    public const REASON_MANUAL_HOLD = 'manual_hold';

    /** The rolling per-day or per-week contact ceiling is reached. */
    public const REASON_CONTACT_LIMIT = 'contact_limit';

    /** Quiet hours, Shabbat or a festival. */
    public const REASON_SEND_WINDOW = 'send_window';

    /** The deliverability breaker is holding bulk mail. */
    public const REASON_DELIVERABILITY_PAUSED = 'deliverability_paused';

    /** Someone asked for a fresh verification link a moment ago. */
    public const REASON_RECENT_VERIFICATION_RESEND = 'recent_verification_resend';

    /** An operator paused recovery for this one user. */
    public const REASON_USER_PAUSED = 'user_paused';

    // --- Reasons a decision is SKIP. This slot, not the journey. ---------

    /** An admin already sent this stage's message by hand. */
    public const REASON_REPLACED_BY_MANUAL = 'replaced_by_manual';

    /** A send for this slot is already in flight. */
    public const REASON_ALREADY_IN_FLIGHT = 'already_in_flight';

    // --- Reasons a decision is EXIT. Terminal. ---------------------------

    /** They did the thing. */
    public const REASON_STAGE_ADVANCED = 'stage_advanced';

    /** They are fully activated. */
    public const REASON_STAGE_COMPLETE = 'stage_complete';

    /** Both messages for this purpose have been used. */
    public const REASON_ALLOWANCE_EXHAUSTED = 'allowance_exhausted';

    /** Past the onboarding window recovery is allowed to operate in. */
    public const REASON_WINDOW_EXPIRED = 'window_expired';

    /**
     * Outranked for longer than the message stayed true.
     *
     * The one stop that is our decision rather than the recipient's situation:
     * they were going to receive this, every other message mattered more every
     * time we looked, and eventually we cancelled it. Recorded because the
     * alternative is a customer asking why they never heard about their draft
     * and an operator finding nothing at all in the one view built to explain
     * silence.
     */
    public const REASON_STALE_AFTER_DEFERRAL = 'stale_after_deferral';

    /** Automatic recovery is switched off. */
    public const REASON_RECOVERY_DISABLED = 'recovery_disabled';

    /** Registered before the cutover; never enrolled deliberately. */
    public const REASON_OUTSIDE_COHORT = 'outside_cohort';

    /** Unsubscribed, suppressed, or opted out of the category. */
    public const REASON_CONSENT_BLOCKED = 'consent_blocked';

    /** Blocked or deleted account. */
    public const REASON_ACCOUNT_INELIGIBLE = 'account_ineligible';

    /** The form this message is about is gone, closed or no longer theirs. */
    public const REASON_FORM_UNAVAILABLE = 'form_unavailable';

    /** The form this journey was about has since been deleted. */
    public const REASON_FORM_DELETED = 'form_deleted';

    /**
     * Another email already told them the same thing.
     *
     * "Your first response arrived" to somebody whose own per-response
     * notification delivered that response to their inbox minutes earlier.
     */
    public const REASON_ALREADY_NOTIFIED = 'already_notified';

    /**
     * The news went stale while the message waited.
     *
     * A first-response note held overnight, by which time the form has more
     * responses and "your first one is in" is no longer true.
     */
    public const REASON_SUPERSEDED_BY_RESPONSES = 'superseded_by_responses';

    /**
     * A step condition stopped the journey, and none of the named reasons
     * fits. The condition key is in the context.
     */
    public const REASON_CONDITION_FAILED = 'condition_failed';

    // --- Reasons a SEND carries. Informational. -------------------------

    /**
     * Sent, in the version for somebody who already reached the journey's goal.
     *
     * The welcome to a person who created a form before it reached them points
     * at their forms rather than asking them to create a first one. Recorded
     * so the admin view says why their copy differs from the usual one.
     */
    public const REASON_GOAL_REACHED_VARIANT = 'goal_reached_variant';

    // --- Reasons a decision is ATTENTION. Someone must look. -------------

    /** The template is missing, archived or invalid. */
    public const REASON_TEMPLATE_UNAVAILABLE = 'template_unavailable';

    /** The template asks for variables the context cannot answer. */
    public const REASON_CONTEXT_MISSING = 'context_missing';

    /** We handed it to the transport and do not know what happened. */
    public const REASON_HANDOFF_UNCERTAIN = 'handoff_uncertain';

    /** The transport refused it outright. */
    public const REASON_DELIVERY_FAILED = 'delivery_failed';

    public function __construct(
        public readonly string $decision,
        public readonly ?string $reason = null,
        public readonly ?RecoveryPurpose $purpose = null,
        public readonly ?RecoveryStage $stage = null,
        /** When this might become sendable. Null when it never will. */
        public readonly ?Carbon $nextEligibleAt = null,
        /** Which message in the purpose's sequence this is. 1-based. */
        public readonly ?int $ordinal = null,
        /** Free-form, safe-to-display detail. Never tokens or addresses. */
        public readonly array $context = [],
    ) {
    }

    public static function send(
        RecoveryPurpose $purpose,
        RecoveryStage $stage,
        int $ordinal,
        array $context = [],
    ): self {
        return new self(self::SEND, null, $purpose, $stage, null, $ordinal, $context);
    }

    public static function defer(
        string $reason,
        ?Carbon $retryAt = null,
        ?RecoveryPurpose $purpose = null,
        ?RecoveryStage $stage = null,
        ?int $ordinal = null,
        array $context = [],
    ): self {
        return new self(self::DEFER, $reason, $purpose, $stage, $retryAt, $ordinal, $context);
    }

    public static function skip(
        string $reason,
        ?RecoveryPurpose $purpose = null,
        ?RecoveryStage $stage = null,
        ?int $ordinal = null,
        array $context = [],
    ): self {
        return new self(self::SKIP, $reason, $purpose, $stage, null, $ordinal, $context);
    }

    public static function exit(
        string $reason,
        ?RecoveryPurpose $purpose = null,
        ?RecoveryStage $stage = null,
        array $context = [],
    ): self {
        return new self(self::EXIT, $reason, $purpose, $stage, null, null, $context);
    }

    public static function attention(
        string $reason,
        ?RecoveryPurpose $purpose = null,
        ?RecoveryStage $stage = null,
        array $context = [],
    ): self {
        return new self(self::ATTENTION, $reason, $purpose, $stage, null, null, $context);
    }

    public function isSend(): bool
    {
        return $this->decision === self::SEND;
    }

    public function isDefer(): bool
    {
        return $this->decision === self::DEFER;
    }

    public function isTerminal(): bool
    {
        return $this->decision === self::EXIT;
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'decision' => $this->decision,
            'reason' => $this->reason,
            'purpose' => $this->purpose?->value,
            'stage' => $this->stage?->value,
            'ordinal' => $this->ordinal,
            'next_eligible_at' => $this->nextEligibleAt?->toIso8601String(),
            'context' => $this->context ?: null,
        ];
    }
}
