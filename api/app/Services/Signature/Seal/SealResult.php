<?php

declare(strict_types=1);

namespace App\Services\Signature\Seal;

use DateTimeImmutable;
use InvalidArgumentException;

/**
 * Immutable, structurally validated report from a {@see SealProvider}.
 * Persisted into `meta.signature_evidence.seal` as reported metadata, not
 * cryptographic verification of an artifact, certificate or legal tier.
 */
final class SealResult
{
    public const STATUS_SEALED = 'sealed';
    public const STATUS_PENDING = 'pending';
    public const STATUS_FAILED = 'failed';
    public const STATUS_SKIPPED = 'skipped';

    public function __construct(
        public readonly string $status,
        public readonly string $provider,
        public readonly ?string $sealedAt = null,
        public readonly ?string $reference = null,
        public readonly ?string $error = null,
    ) {
        if (! in_array($status, [self::STATUS_SEALED, self::STATUS_PENDING, self::STATUS_FAILED, self::STATUS_SKIPPED], true)) {
            throw new InvalidArgumentException('Unsupported seal result status.');
        }
        if (! preg_match('/\A[a-z0-9][a-z0-9._-]*\z/', $provider)) {
            throw new InvalidArgumentException('Seal result provider must be a stable lowercase identifier.');
        }
        if ($provider === 'null' && $status !== self::STATUS_SKIPPED) {
            throw new InvalidArgumentException('The null seal provider can only report a skipped result.');
        }
        if ($reference !== null && trim($reference) === '') {
            throw new InvalidArgumentException('Seal result reference must not be blank.');
        }
        if (in_array($status, [self::STATUS_SEALED, self::STATUS_PENDING], true) && $reference === null) {
            throw new InvalidArgumentException('A sealed or pending report requires a provider reference.');
        }
        if ($status === self::STATUS_SKIPPED && $reference !== null) {
            throw new InvalidArgumentException('A skipped seal result cannot contain a provider reference.');
        }
        if ($error !== null && ($status !== self::STATUS_FAILED || trim($error) === '')) {
            throw new InvalidArgumentException('Only a failed seal result can contain a nonblank error.');
        }
        if ($status === self::STATUS_SEALED) {
            if ($sealedAt === null || ! self::isTimestamp($sealedAt)) {
                throw new InvalidArgumentException('A sealed report requires an explicit RFC3339 provider timestamp.');
            }
        } elseif ($sealedAt !== null) {
            throw new InvalidArgumentException('Only a sealed report can contain a sealing timestamp.');
        }
    }

    /** The provider reports completion; this does not validate the artifact. */
    public static function sealed(string $provider, string $reference, string $sealedAt): self
    {
        return new self(
            status: self::STATUS_SEALED,
            provider: $provider,
            sealedAt: $sealedAt,
            reference: $reference,
        );
    }

    /** Sealing was accepted and is being processed asynchronously by the provider. */
    public static function pending(string $provider, string $reference): self
    {
        return new self(status: self::STATUS_PENDING, provider: $provider, reference: $reference);
    }

    /** Sealing failed (kept so the evidence records the attempt + reason). */
    public static function failed(string $provider, ?string $error = null): self
    {
        return new self(status: self::STATUS_FAILED, provider: $provider, error: $error);
    }

    /** No sealing performed. A disabled listener does not write a result. */
    public static function skipped(string $provider): self
    {
        return new self(status: self::STATUS_SKIPPED, provider: $provider);
    }

    public function isSealed(): bool
    {
        return $this->status === self::STATUS_SEALED;
    }

    /**
     * @return array<string,string>
     */
    public function toArray(): array
    {
        return array_filter([
            'status' => $this->status,
            'provider' => $this->provider,
            'sealed_at' => $this->sealedAt,
            'reference' => $this->reference,
            'error' => $this->error,
        ], fn ($value) => $value !== null);
    }

    private static function isTimestamp(string $value): bool
    {
        if (! preg_match('/\A\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)\z/', $value)) {
            return false;
        }

        $format = str_contains($value, '.') ? '!Y-m-d\TH:i:s.uP' : '!Y-m-d\TH:i:sP';
        $timestamp = DateTimeImmutable::createFromFormat($format, $value);

        return $timestamp !== false && DateTimeImmutable::getLastErrors() === false;
    }
}
