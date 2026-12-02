<?php

namespace App\Service\Payments\Providers;

/**
 * What Formy asks a provider for when it creates a hosted payment page.
 * The amount is always the one Formy computed on the server.
 */
final class CheckoutRequest
{
    /**
     * @param  array{name?: ?string, email?: ?string, phone?: ?string, tax_id?: ?string}  $payer  prefill only; never sent to a test account
     */
    public function __construct(
        public readonly string $reference,
        public readonly int $amountMinor,
        public readonly string $currency,
        public readonly int $maxInstallments,
        public readonly string $productName,
        public readonly string $successUrl,
        public readonly string $failureUrl,
        public readonly string $cancelUrl,
        public readonly string $webhookUrl,
        public readonly bool $issueDocument = false,
        public readonly array $payer = [],
        public readonly string $language = 'he',
    ) {
    }
}
