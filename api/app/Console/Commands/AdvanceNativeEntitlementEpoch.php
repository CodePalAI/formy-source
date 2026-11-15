<?php

namespace App\Console\Commands;

use App\Service\Plans\EntitlementException;
use App\Service\Plans\NativeEntitlementFreezeMissing;
use App\Service\Plans\NativeEntitlementState;
use Illuminate\Console\Command;

final class AdvanceNativeEntitlementEpoch extends Command
{
    protected $signature = 'native-entitlements:advance
        {--acknowledge-writer-drain : Re-seal after a full writer drain, in maintenance mode}
        {--under-freeze= : Re-seal with the writers running, under the entitlement write freeze this holder holds}';

    protected $description = 'Re-seal native entitlement history for the deployed configuration, under a write freeze or after a writer drain';

    public function handle(NativeEntitlementState $state): int
    {
        $holder = $this->option('under-freeze');
        if (is_string($holder) && $holder !== '') {
            if ($this->option('acknowledge-writer-drain')) {
                $this->error('Pass --under-freeze or --acknowledge-writer-drain, not both.');

                return self::FAILURE;
            }
            try {
                $revision = $state->advanceUnderFreeze($holder);
            } catch (NativeEntitlementFreezeMissing $exception) {
                $this->error($exception->getMessage());

                return self::FAILURE;
            } catch (EntitlementException $exception) {
                $this->error('Nothing was re-sealed: the sealed state is not this release\'s writer generation, or not well formed ('
                    .$exception->getMessage().'). No re-seal can adopt that; see docs/development/mcp-durable-operations.mdx, '
                    .'"Native profiles and deployment gates".');

                return self::FAILURE;
            }
            $this->info('Native entitlement operator epoch advanced to '.$revision.' under the write freeze held by '.$holder.'.');

            return self::SUCCESS;
        }
        if (! $this->option('acknowledge-writer-drain') || ! app()->isDownForMaintenance()) {
            $this->error('Pass --under-freeze=<holder> while holding the entitlement write freeze, or, in maintenance mode, --acknowledge-writer-drain after the PHP, queue, schedule and webhook writer drain.');

            return self::FAILURE;
        }
        $revision = $state->advanceAfterDrain();
        $this->info('Native entitlement operator epoch advanced to '.$revision.'. Restart the qualified writer cohort before leaving maintenance.');

        return self::SUCCESS;
    }
}
