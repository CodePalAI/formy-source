<?php

namespace App\Service\Studio\Power;

use Carbon\CarbonImmutable;

/**
 * What the controller saw this minute: the switch, the counts ECS was asked
 * for, and the demand on Studio.
 */
final class PowerInputs
{
    public function __construct(
        public readonly StudioPowerMode $mode,
        public readonly CarbonImmutable $now,
        public readonly int $engines,
        public readonly int $workers,
        // Documents jobs waiting (ready or delayed) on the documents queues.
        public readonly int $backlog = 0,
        // Documents jobs a worker holds right now.
        public readonly int $reserved = 0,
        // Calls to an engine that have not answered yet, from anywhere.
        public readonly int $inFlight = 0,
        // Runs running, previewing or planning, touched recently.
        public readonly int $activeRuns = 0,
        public readonly ?CarbonImmutable $lastActivity = null,
    ) {
    }

    public function busy(): bool
    {
        return $this->backlog > 0 || $this->reserved > 0 || $this->inFlight > 0 || $this->activeRuns > 0;
    }

    /** Something is being worked on this moment: nothing may be stopped under it. */
    public function working(): bool
    {
        return $this->reserved > 0 || $this->inFlight > 0;
    }

    /** Seconds since anything needed Studio; null when nothing ever did. */
    public function idleSeconds(): ?int
    {
        return $this->lastActivity === null ? null : max(0, $this->now->getTimestamp() - $this->lastActivity->getTimestamp());
    }
}
