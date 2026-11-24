<?php

namespace App\Service\Plans;

use App\Service\Auth\AuthorizationRevision;
use Illuminate\Support\Facades\DB;
use stdClass;

final readonly class NativeEntitlementState
{
    public function __construct(private NativeEntitlementManifest $manifest)
    {
    }

    public function lock(bool $exclusive = false): stdClass
    {
        if (DB::transactionLevel() < 1) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $lock = match (DB::connection()->getDriverName()) {
            'pgsql' => $exclusive ? 'for update' : 'for share',
            'sqlite' => true,
            default => throw new EntitlementException(EntitlementFailure::Unavailable),
        };
        $state = DB::table('native_entitlement_policy_state')->where('id', 1)->lock($lock)->first();
        $this->assertShape($state);

        return $state;
    }

    public function assertCurrent(?stdClass $state): void
    {
        $this->assertShape($state);
        if (! hash_equals($state->config_fingerprint, $this->manifest->fingerprint())) {
            throw new EntitlementException(EntitlementFailure::Unavailable);
        }
    }

    /**
     * assertCurrent, except that a stale seal under an entitlement write
     * freeze is a re-seal in progress: the caller is told to come back in a
     * few minutes (EntitlementWritesFrozen) rather than that entitlements are
     * unavailable, which the native entitlement alarm counts.
     */
    public function assertCurrentOrFrozen(?stdClass $state): void
    {
        try {
            $this->assertCurrent($state);
        } catch (EntitlementException $exception) {
            if ($exception->failure === EntitlementFailure::Unavailable
                && ($until = NativeEntitlementFreeze::untilIn($state)) !== null) {
                throw new EntitlementWritesFrozen($until);
            }
            throw $exception;
        }
    }

    public function advanceAfterDrain(): int
    {
        if (DB::transactionLevel() !== 0 || ! app()->isDownForMaintenance()) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }

        return DB::transaction(function (): int {
            $state = $this->lock(true);
            $revision = AuthorizationRevision::next($state->operator_revision);
            DB::table('native_entitlement_policy_state')->where('id', 1)->update([
                'operator_revision' => $revision,
                'writer_generation' => EntitlementProfile::WRITER_GENERATION,
                'config_fingerprint' => $this->manifest->fingerprint(),
                'updated_at' => now(),
            ]);

            return $revision;
        });
    }

    /**
     * Re-seal with the writers running, under the entitlement write freeze
     * $holder holds. The freeze keeps every billing and entitlement fact
     * still, and taking this row FOR UPDATE waits out any gateway transaction
     * in flight, so the new seal is taken over exactly the facts the old one
     * covered. Only the configuration may differ: a writer generation change
     * fails lock()'s shape check here, as it does in advanceAfterDrain.
     */
    public function advanceUnderFreeze(string $holder): int
    {
        if (DB::transactionLevel() !== 0) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }

        return DB::transaction(function () use ($holder): int {
            $state = $this->lock(true);
            if (NativeEntitlementFreeze::holderIn($state) !== $holder) {
                throw new NativeEntitlementFreezeMissing($holder);
            }
            $revision = AuthorizationRevision::next($state->operator_revision);
            DB::table('native_entitlement_policy_state')->where('id', 1)->update([
                'operator_revision' => $revision,
                'config_fingerprint' => $this->manifest->fingerprint(),
                'updated_at' => now(),
            ]);

            return $revision;
        });
    }

    private function assertShape(?stdClass $state): void
    {
        if ($state === null || $state->writer_generation !== EntitlementProfile::WRITER_GENERATION
            || ! AuthorizationRevision::valid($state->operator_revision)
            || ! AuthorizationRevision::valid($state->global_flag_revision)
            || ! is_string($state->config_fingerprint) || ! preg_match('/\A[a-f0-9]{64}\z/', $state->config_fingerprint)) {
            throw new EntitlementException(EntitlementFailure::Unavailable);
        }
    }
}
