<?php

namespace App\Console\Commands;

use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementFreeze;
use App\Service\Plans\NativeEntitlementState;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Reports a sealed native entitlement state that no longer matches the
 * deployed configuration.
 *
 * The state row is sealed against a private fingerprint of the plans, prices,
 * feature-flag catalog and the deployment flags it names (see
 * NativeEntitlementManifest). A deploy that changes any of them leaves every
 * NativeEntitlementRoots caller failing, a paid upgrade's branding sync among
 * them, until an operator re-seals it with `native-entitlements:advance`. On
 * 2026-09-24 a new catalog flag did exactly that, and nothing showed until a
 * customer paid on 2026-10-04.
 *
 * Read-only: it never re-seals.
 *
 * While a re-seal holds the entitlement write freeze (NativeEntitlementFreeze),
 * a mismatch is the re-seal in progress, not an incident: the release rolls
 * out under the freeze and is sealed right after. It says so without the log
 * line the alarm counts, unless `--strict` (the re-seal's own check) asks.
 *
 * `--deploy-gate` is how deploy-prod.yml asks the question before a rollout,
 * from a one-off task built from the next release's image and environment. That
 * configuration is not live, so a mismatch is the deploy's problem rather than
 * production's: it exits STALE without the log line the alarm counts, or
 * GENERATION when the release changes the writer generation, which no re-seal
 * can adopt.
 */
final class CheckNativeEntitlementEpoch extends Command
{
    /** The deploy gate's "would be stale", distinct from a failure to tell. */
    public const STALE = 3;

    /** The deploy gate's "changes the writer generation", which no re-seal can adopt. */
    public const GENERATION = 5;

    protected $signature = 'native-entitlements:check
        {--deploy-gate : Report a mismatch with exit code 3 (5 for a writer generation change) and no alarm log line, for a configuration that is not deployed yet}
        {--strict : Fail on a mismatch even while a re-seal holds the entitlement write freeze}';

    protected $description = 'Report when the deployed entitlement configuration no longer matches the sealed native entitlement state';

    public function handle(NativeEntitlementState $state): int
    {
        $row = DB::table('native_entitlement_policy_state')->where('id', 1)->first();
        try {
            $state->assertCurrent($row);
        } catch (EntitlementException) {
            if ($this->option('deploy-gate')) {
                if ($row !== null && (int) $row->writer_generation !== EntitlementProfile::WRITER_GENERATION) {
                    $this->error('Deploy gate: this release changes the native entitlement writer generation (sealed '
                        .$row->writer_generation.', release '.EntitlementProfile::WRITER_GENERATION.'). No re-seal can adopt that: a writer generation change ships with its own migration and the drained activation in docs/development/mcp-durable-operations.mdx, "Native profiles and deployment gates".');

                    return self::GENERATION;
                }
                $this->error('Deploy gate: this release\'s configuration does not match the sealed native entitlement state. Deploying it would stop paid upgrades until a re-seal.');

                return self::STALE;
            }
            if (! $this->option('strict') && ($until = NativeEntitlementFreeze::untilIn($row)) !== null) {
                $holder = NativeEntitlementFreeze::holderIn($row);
                Log::info('NativeEntitlementStaleUnderFreeze', ['holder' => $holder, 'until' => $until->toIso8601String()]);
                $this->warn('Native entitlement state does not match this configuration, but '.$holder
                    .' holds the entitlement write freeze until '.$until->toIso8601String().': a re-seal is in progress.');

                return self::SUCCESS;
            }
            // The marker is what the CloudWatch alarm in infra/terraform/alarms.tf
            // counts; keep the two in step. Never log the fingerprint itself.
            Log::critical('NativeEntitlementConfigStale: the deployed plan, price or feature-flag configuration no longer matches the sealed native entitlement state. Paid upgrades and other entitlement checks fail until an operator re-seals it with native-entitlements:advance (docs/development/mcp-durable-operations.mdx).');
            $this->error('Native entitlement state is stale: run the Re-seal native entitlements workflow, which freezes entitlement writes and runs native-entitlements:advance --under-freeze.');

            return self::FAILURE;
        }

        $this->info($this->option('deploy-gate')
            ? 'Deploy gate: this release\'s configuration matches the sealed native entitlement state.'
            : 'Native entitlement state matches the deployed configuration.');

        return self::SUCCESS;
    }
}
