<?php

namespace App\Service\Payments;

/**
 * What one response owes, as PaymentAmountResolver worked it out.
 *
 *  - `owed`: an amount between the configured bounds, in agorot.
 *  - `nothing`: no payment for this response (the block was hidden on the
 *    respondent's path, or the amount came to ₪0). The response completes
 *    normally, with no payment row.
 *  - `refused`: an amount Formy will not ask for (unresolvable, below the
 *    minimum or above the maximum). The response is refused, so a respondent
 *    never submits a form they then cannot pay.
 */
final class AmountResolution
{
    public const OWED = 'owed';

    public const NOTHING = 'nothing';

    public const REFUSED = 'refused';

    private function __construct(
        public readonly string $outcome,
        public readonly ?int $amountMinor,
        public readonly ?string $source,
        public readonly array $inputs,
        public readonly ?string $reason,
    ) {
    }

    public static function owed(int $amountMinor, string $source, array $inputs): self
    {
        return new self(self::OWED, $amountMinor, $source, $inputs, null);
    }

    public static function nothing(string $reason, ?string $source = null, array $inputs = []): self
    {
        return new self(self::NOTHING, null, $source, $inputs, $reason);
    }

    public static function refused(string $reason, ?string $source = null, array $inputs = []): self
    {
        return new self(self::REFUSED, null, $source, $inputs, $reason);
    }

    public function isOwed(): bool
    {
        return $this->outcome === self::OWED;
    }

    public function isRefused(): bool
    {
        return $this->outcome === self::REFUSED;
    }
}
