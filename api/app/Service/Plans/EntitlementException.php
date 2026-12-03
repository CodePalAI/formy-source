<?php

namespace App\Service\Plans;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use RuntimeException;

final class EntitlementException extends RuntimeException
{
    public function __construct(public readonly EntitlementFailure $failure)
    {
        parent::__construct($failure->value);
    }

    /**
     * Record a feature check that treated this failure as "no". Ids and the
     * failure only: the caller answers false, so without this a guard that
     * starts refusing (say, inside an outer transaction) would go unnoticed.
     */
    public function logFailedClosed(string $site, string $feature, int|string|null $workspaceId): void
    {
        Log::warning('Entitlement check failed closed.', [
            'site' => $site,
            'feature' => $feature,
            'workspace_id' => $workspaceId,
            'failure' => $this->failure->name,
            'transaction_level' => DB::transactionLevel(),
        ]);
    }
}
