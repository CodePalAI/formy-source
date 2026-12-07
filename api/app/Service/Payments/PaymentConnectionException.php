<?php

namespace App\Service\Payments;

use App\Models\Payments\PaymentConnection;
use App\Service\Payments\Providers\CredentialCheck;
use RuntimeException;

/**
 * Connecting, rotating or checking a payment connection did not succeed.
 *
 * The outcome is what the owner can do about it: fix the details
 * (`invalid`), try again later (`inconclusive`), or use the connection that
 * already exists (`conflict`). The reason picks the sentence.
 */
final class PaymentConnectionException extends RuntimeException
{
    public const OUTCOME_INVALID = 'invalid';
    public const OUTCOME_INCONCLUSIVE = 'inconclusive';
    public const OUTCOME_CONFLICT = 'conflict';

    public function __construct(
        public readonly string $reason,
        public readonly string $outcome,
        public readonly ?string $field = null,
        public readonly ?string $providerCode = null,
        public readonly ?PaymentConnection $existing = null,
    ) {
        parent::__construct($reason);
    }

    public static function fromCheck(CredentialCheck $check): self
    {
        $reason = $check->reason ?? 'unexpected_result';

        return new self(
            $reason,
            $check->rejected() ? self::OUTCOME_INVALID : self::OUTCOME_INCONCLUSIVE,
            match ($reason) {
                'wrong_api_name', 'api_name_not_on_terminal' => 'api_name',
                'create_rejected' => 'terminal_number',
                default => null,
            },
            $check->providerCode,
        );
    }
}
