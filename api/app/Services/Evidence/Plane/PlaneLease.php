<?php

namespace App\Services\Evidence\Plane;

use Carbon\CarbonImmutable;
use InvalidArgumentException;

final class PlaneLease
{
    public function __construct(
        public readonly string $id,
        public readonly int $epoch,
        public readonly string $state,
        public readonly CarbonImmutable $issuedAt,
        public readonly CarbonImmutable $expiresAt,
    ) {
    }

    public function remainingSeconds(?CarbonImmutable $now = null): float
    {
        $now ??= CarbonImmutable::now('UTC');

        return max(0.0, ($this->expiresAt->getTimestampMs() - $now->getTimestampMs()) / 1000);
    }

    public static function fromArray(array $data): self
    {
        foreach (['lease_id', 'epoch', 'state', 'issued_at', 'expires_at'] as $key) {
            if (! array_key_exists($key, $data)) {
                throw new InvalidArgumentException("Missing plane lease field [$key].");
            }
        }

        return new self(
            (string) $data['lease_id'],
            (int) $data['epoch'],
            (string) $data['state'],
            CarbonImmutable::parse($data['issued_at'])->utc(),
            CarbonImmutable::parse($data['expires_at'])->utc(),
        );
    }

    public function toArray(): array
    {
        return [
            'lease_id' => $this->id,
            'epoch' => $this->epoch,
            'state' => $this->state,
            'issued_at' => $this->issuedAt->toJSON(),
            'expires_at' => $this->expiresAt->toJSON(),
        ];
    }
}
