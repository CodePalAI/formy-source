<?php

namespace App\Service\Payments\Providers;

/**
 * The outcome of checking credentials with the provider.
 *
 * `inconclusive` means the provider could not be asked (network, an
 * unexpected answer): it says nothing about the credentials, so a saved
 * connection keeps its status.
 */
final class CredentialCheck
{
    public const OK = 'ok';
    public const INVALID = 'invalid';
    public const INCONCLUSIVE = 'inconclusive';

    public function __construct(
        public readonly string $outcome,
        public readonly ?string $reason = null,
        public readonly ?string $providerCode = null,
    ) {
    }

    public static function ok(): self
    {
        return new self(self::OK);
    }

    public static function invalid(string $reason, ?string $providerCode = null): self
    {
        return new self(self::INVALID, $reason, $providerCode);
    }

    public static function inconclusive(string $reason, ?string $providerCode = null): self
    {
        return new self(self::INCONCLUSIVE, $reason, $providerCode);
    }

    public function passed(): bool
    {
        return $this->outcome === self::OK;
    }

    public function rejected(): bool
    {
        return $this->outcome === self::INVALID;
    }
}
