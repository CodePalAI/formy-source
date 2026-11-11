<?php

namespace App\Service\Costs\Providers;

use App\Service\Costs\CheckContext;
use App\Service\Costs\CheckResult;

/**
 * A vendor with nothing to ask: no balance or usage API we can read with the
 * credentials Formy holds. Listed so the page links to its billing and usage
 * screens, judged only on what an admin records.
 */
class ManualOnly extends CostProvider
{
    public function inUse(): bool
    {
        foreach ((array) ($this->definition['in_use'] ?? []) as $key) {
            if (filled(config($key))) {
                return true;
            }
        }

        return false;
    }

    public function checkable(): bool
    {
        return false;
    }

    public function acceptsManualBalance(): bool
    {
        return $this->billing() === 'prepaid';
    }

    public function parse(array $responses, CheckContext $context): CheckResult
    {
        $balance = $context->state->manual_balance;

        return new CheckResult(
            balance: $balance,
            balanceUnit: $balance !== null ? (string) ($this->definition['unit'] ?? 'USD') : null,
            balanceEstimated: $balance !== null,
            details: ['not_monitored' => true],
        );
    }
}
