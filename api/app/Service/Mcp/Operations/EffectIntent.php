<?php

namespace App\Service\Mcp\Operations;

use Carbon\CarbonImmutable;
use stdClass;

final readonly class EffectIntent
{
    public function __construct(
        public string $executor,
        public stdClass $destination,
        public stdClass $payload,
        public ?CarbonImmutable $scheduledAt = null,
    ) {
        if (! preg_match('/\A[a-z][a-z0-9_.-]{0,79}\z/', $executor)) {
            throw new OperationException(OperationFailure::InvalidInput);
        }
    }

    public function value(): stdClass
    {
        return (object) [
            'executor' => $this->executor,
            'destination' => $this->destination,
            'payload' => $this->payload,
            'scheduled_at' => $this->scheduledAt?->utc()->format('Y-m-d\TH:i:s\Z'),
        ];
    }

    public static function fromValue(stdClass $value): self
    {
        return new self(
            $value->executor,
            $value->destination,
            $value->payload,
            $value->scheduled_at === null ? null : CarbonImmutable::parse($value->scheduled_at),
        );
    }
}
