<?php

namespace App\Service\Studio\Power;

/**
 * The counts Studio should run at, and why. Reasons:
 *
 *   fixed          the deploy's counts
 *   fixed_holding  `fixed`, but what runs above it waits for work in hand
 *   load           more than now, for the queue
 *   busy           as now: there is work, nothing is stopped under it
 *   cooling_down   as now: idle, but not yet for the cool-down window
 *   baseline       one engine and one worker (the floor)
 *   sleeping       going to none
 *   asleep         none, and none needed
 */
final class PowerDecision
{
    public function __construct(
        public readonly int $engines,
        public readonly int $workers,
        public readonly string $reason,
        public readonly bool $inHours = false,
    ) {
    }

    public function same(int $engines, int $workers): bool
    {
        return $this->engines === $engines && $this->workers === $workers;
    }

    /** @return array{engines: int, workers: int, reason: string, in_hours: bool} */
    public function toArray(): array
    {
        return [
            'engines' => $this->engines,
            'workers' => $this->workers,
            'reason' => $this->reason,
            'in_hours' => $this->inHours,
        ];
    }
}
