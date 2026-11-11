<?php

namespace App\Service\Morning\Partner;

/**
 * What Morning said to one connection request, already classified.
 *
 * `providerMessage` is Morning's own (Hebrew) text, bounded, and is only ever
 * shown for an unmapped refusal. It never contains a secret: Morning does not
 * echo the partner code or the callback URL back.
 */
final class MorningPartnerRequestResponse
{
    public function __construct(
        public readonly MorningPartnerRequestOutcome $outcome,
        public readonly ?int $status = null,
        public readonly ?int $providerCode = null,
        public readonly ?string $providerMessage = null,
    ) {
    }
}
