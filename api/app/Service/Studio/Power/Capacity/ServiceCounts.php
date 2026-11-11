<?php

namespace App\Service\Studio\Power\Capacity;

/**
 * One ECS service's counts: what it was asked for, what runs, what starts.
 */
final class ServiceCounts
{
    public function __construct(
        public readonly int $desired,
        public readonly int $running = 0,
        public readonly int $pending = 0,
    ) {
    }

    /** Asked for, not yet running: an engine starting, or one that cannot start. */
    public function shortfall(): int
    {
        return max(0, $this->desired - $this->running);
    }

    /** @return array{desired: int, running: int, pending: int} */
    public function toArray(): array
    {
        return ['desired' => $this->desired, 'running' => $this->running, 'pending' => $this->pending];
    }

    /** @param  array<string, mixed>  $values */
    public static function fromArray(array $values): self
    {
        return new self((int) ($values['desired'] ?? 0), (int) ($values['running'] ?? 0), (int) ($values['pending'] ?? 0));
    }
}
