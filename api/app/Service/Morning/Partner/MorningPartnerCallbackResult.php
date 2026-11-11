<?php

namespace App\Service\Morning\Partner;

use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningPartnerConnectionAttempt;

/**
 * How one approval callback was settled, and what must happen after commit.
 *
 * `reason` is a stable machine word for telemetry and tests; the HTTP body
 * Morning receives never carries it.
 */
final class MorningPartnerCallbackResult
{
    public const CONNECTED = 'connected';
    public const ADDITIONAL_KEY = 'additional_key';
    public const REPLAYED = 'replayed';
    public const LATE_DISCARDED = 'late_discarded';
    public const DUPLICATE_DISCARDED = 'duplicate_discarded';
    public const DUPLICATE_BUSINESS = 'duplicate_business';
    public const RECONNECTED_IN_PLACE = 'reconnected_in_place';
    public const EMAIL_MISMATCH = 'email_mismatch';
    public const IDENTITY_MISMATCH = 'identity_mismatch';

    /**
     * @param array{environment: string, email: string, morning_user_id: string}|null $providerDisconnect
     */
    public function __construct(
        public readonly int $status,
        public readonly string $reason,
        public readonly ?MorningPartnerConnectionAttempt $attempt = null,
        public readonly ?MorningConnection $connection = null,
        public readonly ?array $providerDisconnect = null,
    ) {
    }

    /**
     * @param array{environment: string, email: string, morning_user_id: string}|null $providerDisconnect
     */
    public static function rejected(
        int $status,
        string $reason,
        ?MorningPartnerConnectionAttempt $attempt = null,
        ?array $providerDisconnect = null,
    ): self {
        return new self($status, $reason, $attempt, providerDisconnect: $providerDisconnect);
    }

    /** Whether anything must run after the transaction commits. */
    public function hasFollowUp(): bool
    {
        return $this->accepted() || $this->providerDisconnect !== null;
    }

    public function accepted(): bool
    {
        return $this->status >= 200 && $this->status < 300;
    }

    public function createdConnection(): bool
    {
        return $this->connection !== null && in_array($this->reason, [self::CONNECTED, self::ADDITIONAL_KEY, self::RECONNECTED_IN_PLACE], true);
    }
}
