<?php

namespace App\Services\Messaging;

use LogicException;
use WeakMap;

/**
 * What happened to one send attempt.
 *
 * Provider acceptance and handset delivery are different facts. An unknown
 * outcome may already be billed and must not be replayed automatically.
 * Only explicit transient rejections may be retried.
 */
final class MessageResult
{
    /** @var WeakMap<self, ProviderResponseObservation>|null */
    private static ?WeakMap $observations = null;

    private function __construct(
        public readonly bool $delivered,
        public readonly ?string $providerMessageId,
        public readonly ?string $errorCode,
        public readonly ?string $errorMessage,
        public readonly bool $retryable,
        public readonly string $provider,
        public readonly bool $accepted,
        public readonly string $status,
        public readonly ?string $deliveryId = null,
    ) {
    }

    public static function sent(string $provider, ?string $providerMessageId = null): self
    {
        return new self(
            delivered: true,
            providerMessageId: $providerMessageId,
            errorCode: null,
            errorMessage: null,
            retryable: false,
            provider: $provider,
            accepted: true,
            status: 'sent',
        );
    }

    /** Provider acceptance is not a delivery receipt. */
    public static function accepted(string $provider, string $providerMessageId): self
    {
        return new self(
            delivered: false,
            providerMessageId: $providerMessageId,
            errorCode: null,
            errorMessage: null,
            retryable: false,
            provider: $provider,
            accepted: true,
            status: 'accepted',
        );
    }

    /** Do not automatically replay a request that may already have been billed. */
    public static function unknown(string $provider, string $errorCode): self
    {
        return new self(
            delivered: false,
            providerMessageId: null,
            errorCode: $errorCode,
            errorMessage: 'The provider outcome is unknown; delivery must be reconciled before retrying.',
            retryable: false,
            provider: $provider,
            accepted: false,
            status: 'unknown',
        );
    }

    public static function failed(
        string $provider,
        ?string $errorCode = null,
        ?string $errorMessage = null,
        bool $retryable = false,
    ): self {
        return new self(
            delivered: false,
            providerMessageId: null,
            errorCode: $errorCode,
            errorMessage: $errorMessage,
            retryable: $retryable,
            provider: $provider,
            accepted: false,
            status: 'failed',
        );
    }

    /**
     * The channel is not available at all — no driver, no credentials, or the
     * driver is switched off. Distinct from a failed send: nothing was
     * attempted, so there is nothing to retry and no cost was incurred.
     */
    public static function unavailable(string $provider, string $reason): self
    {
        return new self(
            delivered: false,
            providerMessageId: null,
            errorCode: 'channel_unavailable',
            errorMessage: $reason,
            retryable: false,
            provider: $provider,
            accepted: false,
            status: 'unavailable',
        );
    }

    public function withDeliveryId(string $id): self
    {
        return new self(
            delivered: $this->delivered,
            providerMessageId: $this->providerMessageId,
            errorCode: $this->errorCode,
            errorMessage: $this->errorMessage,
            retryable: $this->retryable,
            provider: $this->provider,
            accepted: $this->accepted,
            status: $this->status,
            deliveryId: $id,
        );
    }

    public function observeProviderResponse(mixed $status, mixed $acknowledgementWasString): self
    {
        $observation = ProviderResponseObservation::capture($status, $acknowledgementWasString);
        self::$observations ??= new WeakMap();
        if (isset(self::$observations[$this])) {
            throw new LogicException('A driver result cannot replace its provider observation.');
        }
        self::$observations[$this] = $observation;

        return $this;
    }

    public function providerResponseObservation(): ?ProviderResponseObservation
    {
        return self::$observations[$this] ?? null;
    }

    /** @return array<string,mixed> safe to persist in an audit record */
    public function toAudit(): array
    {
        return array_filter([
            'provider' => $this->provider,
            'accepted' => $this->accepted,
            'delivered' => $this->delivered,
            'status' => $this->status,
            'delivery_id' => $this->deliveryId,
            'provider_message_id' => $this->providerMessageId,
            'error_code' => $this->errorCode,
            'error_message' => $this->errorMessage,
        ], static fn ($value) => $value !== null);
    }
}
