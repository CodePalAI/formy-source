<?php

namespace App\Service\Morning\Partner;

use App\Models\Morning\MorningPartnerConnectionAttempt;

/**
 * What asking Morning to connect a user produced.
 *
 * `attempt` is the request the owner should now be looking at — usually the
 * one just created, but for `already_pending` it is the earlier request whose
 * approval email is still live, if Formy has one.
 */
final class MorningPartnerRequestResult
{
    public function __construct(
        public readonly MorningPartnerRequestOutcome $outcome,
        public readonly ?MorningPartnerConnectionAttempt $attempt = null,
        public readonly ?string $providerMessage = null,
        public readonly bool $reused = false,
    ) {
    }

    public function message(): string
    {
        if ($this->outcome === MorningPartnerRequestOutcome::REJECTED && $this->providerMessage) {
            return trans('messages.morning.partner.outcomes.rejected_with_reason', ['reason' => $this->providerMessage]);
        }

        return trans($this->outcome->messageKey());
    }
}
