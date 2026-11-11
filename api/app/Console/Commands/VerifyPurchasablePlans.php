<?php

namespace App\Console\Commands;

use App\Service\BillingHelper;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

/**
 * Guards the rule that every plan we advertise must actually be purchasable.
 *
 * A self-serve tier is rendered on the pricing page straight from
 * `config/plans.php`, but the checkout needs a Paddle price id from
 * `config/pricing.php` (env-provided). When those two drift apart, a customer
 * can pick a plan, reach checkout and never be able to pay — a failure that is
 * invisible to us because it looks like an ordinary 4xx response.
 *
 * Runs on the schedule (and is worth running in deploy smoke checks) so the
 * drift is reported the day it appears rather than by a customer email.
 */
class VerifyPurchasablePlans extends Command
{
    protected $signature = 'plans:verify-purchasable';

    protected $description = 'Verify every advertised self-serve plan has a usable Paddle price for both billing intervals.';

    public function handle(): int
    {
        if (!pricing_enabled()) {
            $this->info('Pricing is disabled on this instance; nothing to verify.');

            return self::SUCCESS;
        }

        $missing = BillingHelper::unpurchasableFamilies();

        if ($missing === []) {
            $this->info('All advertised plans are purchasable.');

            return self::SUCCESS;
        }

        foreach ($missing as $family => $intervals) {
            $this->error($family === 'extra_user'
                ? sprintf(
                    'Seat add-on has no Paddle price for: %s — teams over their included seats are billed nothing for the extras.',
                    implode(', ', $intervals)
                )
                : sprintf(
                    'Plan "%s" is advertised but not purchasable — missing Paddle price for: %s',
                    $family,
                    implode(', ', $intervals)
                ));
        }

        // Error level so the `sentry` log channel raises this as an issue.
        Log::error('Advertised plans are not purchasable', [
            'missing' => $missing,
            'environment' => app()->environment(),
        ]);

        return self::FAILURE;
    }
}
