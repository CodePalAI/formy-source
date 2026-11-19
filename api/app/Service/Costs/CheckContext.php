<?php

namespace App\Service\Costs;

use App\Models\Costs\ApiCostProvider;
use Carbon\CarbonImmutable;

/**
 * What a provider check may know besides the provider's own answer: the
 * clock, and the state an admin keeps for it (a recorded balance).
 */
final class CheckContext
{
    public function __construct(
        public readonly CarbonImmutable $now,
        public readonly ApiCostProvider $state,
    ) {
    }

    public function monthStart(): CarbonImmutable
    {
        return $this->now->utc()->startOfMonth();
    }

    /** When the admin last recorded a balance, if they did. */
    public function anchor(): ?CarbonImmutable
    {
        return $this->state->manual_balance !== null && $this->state->manual_balance_at !== null
            ? CarbonImmutable::instance($this->state->manual_balance_at)->utc()
            : null;
    }
}
