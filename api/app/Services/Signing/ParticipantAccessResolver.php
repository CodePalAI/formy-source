<?php

namespace App\Services\Signing;

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Forms\Submissions\SubmissionTargetLock;

/**
 * Turns a signing link into a decision about what its holder may do.
 *
 * This is the entire authorisation boundary of the feature. Participants have
 * no account, no password and no session — the token is the only credential,
 * so every check that matters happens here, once, and every participant-facing
 * endpoint goes through it.
 *
 * Two independent defences, in this order:
 *
 *  1. The HMAC signature, which rejects anything we did not mint without
 *     touching the database. Scanning the endpoint therefore costs an attacker
 *     everything and costs us a hash.
 *  2. The stored hash of the token, compared in constant time. This is what
 *     makes revocation possible: a signature alone is a bearer credential
 *     valid until it expires, so a cancelled flow could not kill live links.
 *     Nulling the stored hash kills them immediately.
 */
class ParticipantAccessResolver
{
    public function __construct(private readonly ParticipantTokenSigner $signer)
    {
    }

    public static function make(): self
    {
        return new self(ParticipantTokenSigner::fromConfig());
    }

    /** Locked resolution must run inside the caller's transaction. */
    public function resolve(string $token, bool $lockForUpdate = false): ParticipantAccess
    {
        try {
            $payload = $this->signer->verify($token);
        } catch (InvalidParticipantTokenException $e) {
            // An expired token is still provably ours, so we can afford to say
            // so — and saying so is what lets the page offer "ask for a new
            // link" instead of accusing the recipient of holding a fake one.
            return $e->reason === InvalidParticipantTokenException::REASON_EXPIRED
                ? ParticipantAccess::of(ParticipantAccess::STATE_EXPIRED)
                : ParticipantAccess::invalid();
        }

        $submission = $lockForUpdate
            ? SubmissionTargetLock::forId($payload['sid'])
            : null;

        if ($lockForUpdate && ! $submission) {
            return ParticipantAccess::invalid();
        }

        $participant = FormSubmissionParticipant::query()
            ->when($lockForUpdate, fn ($query) => $query->lockForUpdate())
            ->find($payload['pid']);

        if (! $participant) {
            return ParticipantAccess::invalid();
        }

        // The token proves we minted *a* link; these bind it to *this* row, so
        // a token cannot be replayed against a different submission or a
        // different pass of the same chain.
        if ((int) $participant->form_submission_id !== (int) $payload['sid']) {
            return ParticipantAccess::invalid();
        }

        if ((int) $participant->revision !== (int) $payload['rev']) {
            return ParticipantAccess::of(ParticipantAccess::STATE_SUPERSEDED, $participant);
        }

        $submission ??= $participant->submission()->first();

        if (! $submission) {
            return ParticipantAccess::invalid();
        }

        $access = $this->classify($participant, $submission);

        // A spent or revoked link must never act again. But the HMAC already
        // proved this token is one we minted for this exact participant, so
        // when there is an honest explanation — they already signed, the owner
        // cancelled, someone declined — they are entitled to hear it. Telling
        // a manager who signed an hour ago that their link is "invalid" is how
        // this category of product earns support tickets.
        if ($participant->access_token_hash === null) {
            return $access->isActionable() ? ParticipantAccess::invalid() : $access;
        }

        if (! hash_equals($participant->access_token_hash, ParticipantTokenSigner::hash($token))) {
            return ParticipantAccess::invalid();
        }

        // Only now do we know this is the live link and not merely one we once
        // issued to this participant.
        return $access->withVerifiedToken();
    }

    /**
     * Everything below this point is about *why* someone cannot act, not
     * whether they hold a real link. Order matters: the most specific and most
     * reassuring explanation wins, because the recipient is a person who was
     * told to do something and is now finding out they cannot.
     */
    private function classify(
        FormSubmissionParticipant $participant,
        FormSubmission $submission,
    ): ParticipantAccess {
        $with = fn (string $state) => ParticipantAccess::of($state, $participant, $submission);

        if ($participant->status === FormSubmissionParticipant::STATUS_SUPERSEDED) {
            return $with(ParticipantAccess::STATE_SUPERSEDED);
        }

        // Checked before `completed`, because a copy recipient is created
        // complete and would otherwise be told their signature was recorded.
        if ($participant->action === FormSigningStep::ACTION_CC) {
            return $with(ParticipantAccess::STATE_COPY_ONLY);
        }

        if ($participant->status === FormSubmissionParticipant::STATUS_COMPLETED) {
            return $with(ParticipantAccess::STATE_ALREADY_COMPLETED);
        }

        if ($participant->status === FormSubmissionParticipant::STATUS_DECLINED) {
            return $with(ParticipantAccess::STATE_DECLINED);
        }

        if ($participant->status === FormSubmissionParticipant::STATUS_EXPIRED
            || $participant->hasExpired()) {
            return $with(ParticipantAccess::STATE_EXPIRED);
        }

        if ($submission->routing_status === FormSubmission::ROUTING_CANCELLED) {
            return $with(ParticipantAccess::STATE_CANCELLED);
        }

        if ($submission->routing_status === FormSubmission::ROUTING_DECLINED) {
            return $with(ParticipantAccess::STATE_DECLINED);
        }

        if ($submission->routing_status === FormSubmission::ROUTING_COMPLETED) {
            return $with(ParticipantAccess::STATE_FLOW_COMPLETED);
        }

        if ($submission->routing_status === FormSubmission::ROUTING_EXPIRED) {
            return $with(ParticipantAccess::STATE_EXPIRED);
        }

        // The document went back to the respondent for corrections. This
        // signer's pass is over; they will be invited again against the
        // corrected version rather than allowed to act on the stale one.
        if ($submission->routing_status === FormSubmission::ROUTING_CHANGES_REQUESTED) {
            return $with(ParticipantAccess::STATE_SUPERSEDED);
        }

        if ($submission->routing_status !== FormSubmission::ROUTING_IN_PROGRESS) {
            return $with(ParticipantAccess::STATE_CANCELLED);
        }

        if ((int) $participant->revision !== (int) $submission->revision) {
            return $with(ParticipantAccess::STATE_SUPERSEDED);
        }

        if ((int) $participant->routing_order !== (int) $submission->current_routing_order) {
            return $with(ParticipantAccess::STATE_NOT_YET_THEIR_TURN);
        }

        return $with(ParticipantAccess::STATE_ACTIONABLE);
    }
}
