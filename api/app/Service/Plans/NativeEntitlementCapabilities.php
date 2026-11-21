<?php

namespace App\Service\Plans;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

final readonly class NativeEntitlementCapabilities
{
    private const QUALIFIED_WRITER_GENERATION = 1;

    private function __construct(private bool $verified)
    {
    }

    public static function unavailable(): self
    {
        return new self(false);
    }

    /** Eager bootstrap only; supports() and registry discovery never perform I/O. */
    public static function verifyAtBoot(): self
    {
        if (self::QUALIFIED_WRITER_GENERATION !== EntitlementProfile::WRITER_GENERATION
            || config('native-entitlements.authority_generation') !== EntitlementProfile::WRITER_GENERATION
            || DB::connection()->getDriverName() !== 'pgsql') {
            return self::unavailable();
        }
        if (! Schema::hasTable('native_entitlement_policy_state')
            || ! Schema::hasColumn('users', 'entitlement_revision')
            || ! Schema::hasColumn('workspaces', 'entitlement_revision')) {
            Log::warning('native_entitlements.unavailable', ['reason' => 'schema_missing']);

            return self::unavailable();
        }
        try {
            app(NativeEntitlementState::class)->assertCurrent(
                DB::table('native_entitlement_policy_state')->where('id', 1)->first()
            );
        } catch (EntitlementException $exception) {
            if ($exception->failure !== EntitlementFailure::Unavailable) {
                throw $exception;
            }
            Log::warning('native_entitlements.unavailable', ['reason' => 'generation_mismatch']);

            return self::unavailable();
        }

        return new self(true);
    }

    public function supports(EntitlementProfile $profile): bool
    {
        return $this->verified && match ($profile) {
            EntitlementProfile::FormDefinition, EntitlementProfile::WorkspaceRead,
            EntitlementProfile::AccountWorkspaces => true,
            EntitlementProfile::SubmissionQuota => false,
        };
    }
}
