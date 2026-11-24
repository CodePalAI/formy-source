<?php

namespace App\Service\Payments\Providers;

/**
 * What a provider said about one hosted page, normalized.
 *
 * `paid` means only "the provider reports a successful charge". The
 * verifier still checks the reference, the account, the session, the
 * currency and the amount against what Formy asked for before anything is
 * marked paid.
 */
final class ProviderResult
{
    public const PENDING = 'pending';
    public const PAID = 'paid';
    /** The card was declined. The payer may still retry on the same page. */
    public const DECLINED = 'declined';
    public const CANCELLED = 'cancelled';
    public const INVALID_CREDENTIALS = 'invalid_credentials';
    /** The provider could not be asked, or answered something unexpected. */
    public const ERROR = 'error';

    public function __construct(
        public readonly string $status,
        public readonly ?string $providerCode = null,
        public readonly ?string $message = null,
        public readonly ?string $sessionId = null,
        public readonly ?string $reference = null,
        public readonly ?string $accountIdentifier = null,
        public readonly ?string $operation = null,
        public readonly ?string $transactionId = null,
        public readonly ?string $approvalNumber = null,
        public readonly ?int $amountMinor = null,
        public readonly ?string $currency = null,
        public readonly ?int $coinId = null,
        public readonly ?int $installments = null,
        public readonly ?int $firstPaymentMinor = null,
        public readonly ?int $constPaymentMinor = null,
        public readonly ?string $cardLast4 = null,
        public readonly ?string $cardBrand = null,
        public readonly ?string $cardIssuer = null,
        public readonly ?bool $isForeignCard = null,
        public readonly ?string $documentType = null,
        public readonly ?string $documentNumber = null,
        public readonly ?string $documentUrl = null,
    ) {
    }

    public static function error(string $reason, ?string $providerCode = null): self
    {
        return new self(self::ERROR, $providerCode, $reason);
    }

    public function isPaid(): bool
    {
        return $this->status === self::PAID;
    }
}
