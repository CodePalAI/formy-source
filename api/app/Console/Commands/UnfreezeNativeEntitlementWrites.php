<?php

namespace App\Console\Commands;

use App\Service\Plans\NativeEntitlementFreeze;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use InvalidArgumentException;

/**
 * Lift the entitlement write freeze. Idempotent: nothing frozen is success.
 * Another holder's freeze is left alone (exit 2) unless --force.
 */
final class UnfreezeNativeEntitlementWrites extends Command
{
    public const HELD_BY_OTHER = 2;

    protected $signature = 'native-entitlements:unfreeze
        {--holder= : The holder that took it}
        {--force : Lift it whoever holds it}';

    protected $description = 'Lift the billing and entitlement write freeze a native entitlement re-seal took';

    public function handle(NativeEntitlementFreeze $freeze): int
    {
        $holder = (string) $this->option('holder');
        try {
            $result = $freeze->lift($holder, (bool) $this->option('force'));
        } catch (InvalidArgumentException $exception) {
            $this->error($exception->getMessage());

            return self::FAILURE;
        }
        if ($result === 'other') {
            $current = $freeze->current();
            $this->error('Entitlement writes are frozen by '.($current?->holder ?? 'another holder').', not '.$holder.'; left alone. Pass --force to lift it anyway.');

            return self::HELD_BY_OTHER;
        }
        Log::info('NativeEntitlementWritesUnfrozen', ['holder' => $holder, 'result' => $result]);
        $this->info($result === 'lifted'
            ? 'Billing and entitlement writes are no longer frozen.'
            : 'Billing and entitlement writes were not frozen.');

        return self::SUCCESS;
    }
}
