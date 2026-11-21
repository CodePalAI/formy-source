<?php

namespace App\Service\Email;

use App\Models\Email\EmailMessage;

/**
 * What actually happened when we handed an email to the mailer.
 *
 * The engine's older question — "did `send()` return true" — could not answer
 * this. It returned true the moment the call came back, whether the transport
 * had taken the message, whether a consent listener had cancelled it, or
 * whether it had simply been handed into the dark. That is fine for a fire-and
 * -forget nudge and useless the moment something depends on the answer: a
 * message slot that is spent on a send which never happened silences a person
 * we meant to help, and one that is released after a send which did happen
 * emails them twice.
 *
 * So there are three outcomes here, not two, and the third is the one that
 * matters. "I do not know" is a real state, it is recorded as such, and it is
 * shown to a human rather than guessed at.
 */
class TemplateSendOutcome
{
    /** The transport took it. */
    public const ACCEPTED = 'accepted';

    /**
     * It was refused, definitely and for a knowable reason — unsubscribed,
     * suppressed, breaker open, template gone. Nothing was sent, so nothing was
     * spent.
     */
    public const REFUSED = 'refused';

    /**
     * Handed off, nothing came back.
     *
     * Neither "sent" nor "not sent" can be asserted. Held for review, because
     * both guesses have a victim.
     */
    public const UNCERTAIN = 'uncertain';

    public function __construct(
        public readonly string $outcome,
        public readonly ?string $reason = null,
        public readonly ?EmailMessage $message = null,
    ) {
    }

    public static function accepted(?EmailMessage $message = null): self
    {
        return new self(self::ACCEPTED, null, $message);
    }

    public static function refused(string $reason, ?EmailMessage $message = null): self
    {
        return new self(self::REFUSED, $reason, $message);
    }

    public static function uncertain(string $reason, ?EmailMessage $message = null): self
    {
        return new self(self::UNCERTAIN, $reason, $message);
    }

    public function isAccepted(): bool
    {
        return $this->outcome === self::ACCEPTED;
    }

    public function isRefused(): bool
    {
        return $this->outcome === self::REFUSED;
    }

    public function isUncertain(): bool
    {
        return $this->outcome === self::UNCERTAIN;
    }
}
