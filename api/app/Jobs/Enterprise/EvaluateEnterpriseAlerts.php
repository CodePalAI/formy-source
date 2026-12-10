<?php

namespace App\Jobs\Enterprise;

use App\Models\Enterprise\EnterpriseContract;
use App\Service\Enterprise\EnterpriseAlerts;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * Sends a contract's usage alerts as soon as a charge crosses 80% or 100%,
 * rather than waiting for the hourly `formy:enterprise-alerts`. The alerts
 * are idempotent per threshold and period, so a run here and a run there
 * never send the same alert twice.
 */
class EvaluateEnterpriseAlerts implements ShouldQueue, ShouldBeUnique
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 3;

    public int $uniqueFor = 300;

    public function __construct(public readonly int $contractId)
    {
    }

    public function uniqueId(): string
    {
        return 'enterprise-alerts:' . $this->contractId;
    }

    public function handle(EnterpriseAlerts $alerts): void
    {
        $contract = EnterpriseContract::query()->find($this->contractId);

        if ($contract !== null) {
            $alerts->evaluate($contract);
        }
    }
}
