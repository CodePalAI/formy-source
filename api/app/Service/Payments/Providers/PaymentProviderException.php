<?php

namespace App\Service\Payments\Providers;

use RuntimeException;

/**
 * A provider call that did not produce a usable answer. `reason` is a stable
 * code (`network`, `bad_response`, `invalid_credentials`, `rejected`,
 * `unexpected_host`); the message never contains credentials or a raw
 * provider body.
 */
class PaymentProviderException extends RuntimeException
{
    public function __construct(
        public readonly string $reason,
        public readonly ?string $providerCode = null,
        ?string $message = null,
        // For `invalid_credentials`: which credential problem, as a
        // CredentialCheck reason, so the owner is told the right fix.
        public readonly ?string $credentialReason = null,
    ) {
        parent::__construct($message ?? "Payment provider call failed: {$reason}");
    }
}
