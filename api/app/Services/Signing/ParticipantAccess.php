<?php

namespace App\Services\Signing;

use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;

/**
 * The outcome of presenting a signing link.
 *
 * Deliberately a closed set of named states rather than a boolean plus an
 * exception. Every one of these is a screen a real person will land on, often
 * a person who has never heard of us, arriving from an email they were told to
 * act on. "Invalid link" for all of them is what makes this category of
 * product feel broken: a manager whose colleague already signed, a manager
 * whose link expired, and someone who typo'd a URL need three different
 * answers, and only one of them is an error.
 */
final class ParticipantAccess
{
    /** The link is not ours, was tampered with, or has been revoked. */
    public const STATE_INVALID = 'invalid';

    /** Genuine link, but past its lifetime. Recoverable: the owner can resend. */
    public const STATE_EXPIRED = 'expired';

    /** The owner cancelled the whole round-trip. */
    public const STATE_CANCELLED = 'cancelled';

    /** A newer pass exists because someone requested changes. */
    public const STATE_SUPERSEDED = 'superseded';

    /** This person already did their part. Show them their receipt, not an error. */
    public const STATE_ALREADY_COMPLETED = 'already_completed';

    /** Someone earlier or alongside them declined; the chain is dead. */
    public const STATE_DECLINED = 'declined';

    /** Valid, but the chain has not reached them yet. */
    public const STATE_NOT_YET_THEIR_TURN = 'not_yet_their_turn';

    /** The whole flow already finished. */
    public const STATE_FLOW_COMPLETED = 'flow_completed';

    /** They may act now. */
    public const STATE_ACTIONABLE = 'actionable';

    /**
     * Sent the document for their records, and never asked for anything.
     *
     * Distinct from `already_completed` because that screen tells the reader
     * their signature was recorded. Saying that to someone who was only
     * copied is a false statement of legal fact, on a page they can
     * screenshot, from the product that is supposed to be the record.
     */
    public const STATE_COPY_ONLY = 'copy_only';

    private function __construct(
        public readonly string $state,
        public readonly ?FormSubmissionParticipant $participant = null,
        public readonly ?FormSubmission $submission = null,
    ) {
    }

    public static function of(
        string $state,
        ?FormSubmissionParticipant $participant = null,
        ?FormSubmission $submission = null,
    ): self {
        return new self($state, $participant, $submission);
    }

    public static function invalid(): self
    {
        return new self(self::STATE_INVALID);
    }

    public bool $tokenVerified = false;

    public function isActionable(): bool
    {
        return $this->state === self::STATE_ACTIONABLE;
    }

    /**
     * Should the caller acknowledge this link at all?
     *
     * Someone who has already signed, or whose turn has passed, is entitled to
     * a real screen. Someone holding a revoked or forged link is not.
     */
    public function mayReadDocument(): bool
    {
        return $this->participant !== null && $this->state !== self::STATE_INVALID;
    }

    /**
     * Should the caller reveal the document's actual contents?
     *
     * Everything except a signer whose turn has not arrived. They hold a
     * genuine link and will read it soon enough, but not yet:
     *
     *  - the text may still change, because someone ahead of them can send it
     *    back for correction, so what they read now may never be the document;
     *  - if the chain is declined at the first step, they will have read a
     *    commercially sensitive document that they never needed to see;
     *  - the owner may reassign their step to somebody else entirely, and by
     *    then the original recipient has already read it.
     *
     * They still get an honest screen explaining where the document is. They
     * simply do not get its contents until it is genuinely theirs.
     */
    public function mayReadContents(): bool
    {
        // A link whose stored hash has already been cleared cannot be checked
        // against anything — the HMAC proves only that we minted *a* token for
        // this participant, not that this is the one still in force. The
        // reassign path turns that into a real leak: once the replacement
        // recipient acts, the hash is null again and the person who was
        // removed could otherwise read the document with their old link.
        return $this->tokenVerified
            && $this->mayReadDocument()
            && $this->state !== self::STATE_NOT_YET_THEIR_TURN;
    }

    public function withVerifiedToken(): self
    {
        $clone = clone $this;
        $clone->tokenVerified = true;

        return $clone;
    }
}
