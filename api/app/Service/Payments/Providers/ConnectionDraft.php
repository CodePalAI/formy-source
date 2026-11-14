<?php

namespace App\Service\Payments\Providers;

/**
 * Credentials an owner typed in, normalized, not yet saved or checked.
 * Never serialized or logged: `credentials` holds secrets.
 */
final class ConnectionDraft
{
    /**
     * @param  array<string, string>  $credentials
     */
    public function __construct(
        public readonly string $provider,
        public readonly string $accountIdentifier,
        public readonly array $credentials,
    ) {
    }

    public function credential(string $key): ?string
    {
        $value = $this->credentials[$key] ?? null;

        return is_string($value) && $value !== '' ? $value : null;
    }

    public function __debugInfo(): array
    {
        return ['provider' => $this->provider, 'accountIdentifier' => $this->accountIdentifier, 'credentials' => '[redacted]'];
    }
}
