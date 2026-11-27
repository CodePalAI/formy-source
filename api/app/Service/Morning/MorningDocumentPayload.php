<?php

namespace App\Service\Morning;

/**
 * Payload identity: the exact body sent to Morning plus the facts a
 * reconciliation needs to recognise the resulting document later.
 */
class MorningDocumentPayload
{
    public function __construct(
        /** @var array<string, mixed> the document body, exactly as sent */
        public readonly array $body,
        /**
         * The client block used to find or create the client record. It
         * always carries the email, even when the document body deliberately
         * omits it to suppress the provider's mail.
         *
         * @var array<string, mixed>
         */
        public readonly array $clientLookup,
        public readonly string $reference,
        public readonly string $currency,
        public readonly string $clientEmail,
        public readonly bool $priceIncludesVat,
        public readonly bool $sendEmail,
        public readonly string $requestHash,
    ) {
    }

    /**
     * A version of the payload safe to persist and show: no customer contact
     * details, no free text that might carry personal data beyond what the
     * audit trail genuinely needs.
     *
     * The keys here are load-bearing — the reconciler recomputes an expected
     * total from `quantity`, `unit_price` and `price_includes_vat` — so they
     * stay stable even as the wire format underneath them changes.
     *
     * @return array<string, mixed>
     */
    public function redacted(): array
    {
        $income = $this->body['income'][0] ?? [];

        return [
            'type' => $this->body['type'] ?? null,
            'currency' => $this->currency,
            'rate' => $income['currencyRate'] ?? null,
            'vat_type' => $this->body['vatType'] ?? null,
            'row_vat_type' => $income['vatType'] ?? null,
            'quantity' => $income['quantity'] ?? null,
            'unit_price' => $income['price'] ?? null,
            'price_includes_vat' => $this->priceIncludesVat,
            'email_document' => $this->sendEmail,
            'reference' => $this->reference,
        ];
    }
}
