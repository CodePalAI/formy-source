<?php

namespace App\Service\CashCow;

use Carbon\CarbonImmutable;
use SensitiveParameter;

/**
 * What a verified signed_request says: which app, which account, when.
 *
 * The account token is the credential for CashCow's API on this merchant's
 * behalf. It never leaves the server: it is encrypted onto the store row and
 * this object is not serialisable to a response.
 */
final class CashCowLaunchPayload
{
    /**
     * @param  list<string>  $permissions
     */
    public function __construct(
        public readonly int $appId,
        #[SensitiveParameter] public readonly string $accountToken,
        public readonly ?string $device,
        public readonly CarbonImmutable $issuedAt,
        public readonly array $permissions,
    ) {}

    public function tokenFingerprint(): string
    {
        return hash('sha256', 'cashcow-account-token:'.$this->accountToken);
    }

    public function __debugInfo(): array
    {
        return [
            'appId' => $this->appId,
            'accountToken' => '[redacted]',
            'device' => $this->device,
            'issuedAt' => $this->issuedAt->toIso8601String(),
            'permissions' => $this->permissions,
        ];
    }
}
