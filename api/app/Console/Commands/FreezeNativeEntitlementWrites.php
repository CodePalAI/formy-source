<?php

namespace App\Console\Commands;

use App\Service\Plans\NativeEntitlementFreeze;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use InvalidArgumentException;
use RuntimeException;

/**
 * Take (or extend) the entitlement write freeze a re-seal holds instead of
 * draining the writers. It returns once every billing or entitlement write
 * already in flight has finished; from then on they are refused or deferred
 * until `native-entitlements:unfreeze` or the expiry. See NativeEntitlementFreeze
 * and docs/development/mcp-durable-operations.mdx, "Re-sealing".
 */
final class FreezeNativeEntitlementWrites extends Command
{
    protected $signature = 'native-entitlements:freeze
        {--holder= : Who holds it, e.g. deploy-prod/<run id>; only this holder can re-seal under it or lift it}
        {--minutes=120 : When it ends by itself, from now (1-120)}
        {--extend : Only extend a freeze this holder still holds; fail if it lapsed or was lifted}';

    protected $description = 'Freeze billing and entitlement writes for a native entitlement re-seal';

    public function handle(NativeEntitlementFreeze $freeze): int
    {
        $holder = (string) $this->option('holder');
        $minutes = filter_var($this->option('minutes'), FILTER_VALIDATE_INT);
        try {
            if ($minutes === false) {
                throw new InvalidArgumentException('--minutes takes a whole number of minutes.');
            }
            $until = $freeze->freeze($holder, $minutes, extendOnly: (bool) $this->option('extend'));
        } catch (InvalidArgumentException|RuntimeException $exception) {
            $this->error($exception->getMessage());

            return self::FAILURE;
        }
        Log::info('NativeEntitlementWritesFrozen', ['holder' => $holder, 'until' => $until->toIso8601String()]);
        $this->info('Billing and entitlement writes are frozen by '.$holder.' until '.$until->toIso8601String().'.');

        return self::SUCCESS;
    }
}
