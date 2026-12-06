<?php

namespace App\Service\Enterprise;

use App\Service\Plans\NativeEntitlementChanges;
use Closure;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * Runs a contract change that alters what workspaces are entitled to - a
 * link, an activation, new dates, a tier or a feature - as a native
 * entitlement change, so every sealed witness over those workspaces is
 * invalidated rather than left to disagree with the contract.
 *
 * {@see NativeEntitlementChanges} compares each workspace's entitlement facts
 * before and after the write ({@see EnterpriseContracts::entitlementFacts()})
 * and bumps the revision of any that changed. It must be the outermost
 * transaction, so callers run this before opening their own.
 */
final class EnterpriseEntitlementWriter
{
    public function __construct(
        private readonly NativeEntitlementChanges $changes,
        private readonly EnterpriseContracts $contracts,
    ) {
    }

    /**
     * @param  list<int>  $workspaceIds  every workspace whose entitlement the write may change
     */
    public function change(array $workspaceIds, Closure $write): mixed
    {
        $workspaceIds = array_values(array_unique(array_map('intval', $workspaceIds)));
        sort($workspaceIds);

        try {
            if ($workspaceIds === []) {
                return DB::transaction($write);
            }

            if (count($workspaceIds) > (int) config('native-entitlements.max_workspace_roots', 32)) {
                throw new RuntimeException(__('enterprise.errors.too_many_workspaces', [
                    'max' => (int) config('native-entitlements.max_workspace_roots', 32),
                ]));
            }

            return $this->changes->run([], $workspaceIds, $write);
        } finally {
            $this->contracts->forgetWorkspaces($workspaceIds);
            DB::afterCommit(fn () => $this->contracts->forgetWorkspaces($workspaceIds));
        }
    }
}
