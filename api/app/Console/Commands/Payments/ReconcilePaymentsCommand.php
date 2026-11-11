<?php

namespace App\Console\Commands\Payments;

use App\Service\Payments\PaymentReconciler;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

/**
 * Every five minutes: check open payment pages with the provider, let go of
 * requests nobody paid, resend paid responses whose notifications never went
 * out, and wipe the credentials of connections past their 48-hour grace. See
 * PaymentReconciler.
 */
class ReconcilePaymentsCommand extends Command
{
    protected $signature = 'payments:reconcile
        {--dry-run : Count what would be checked, expired and resent without calling the provider or changing anything}';

    protected $description = 'Verify open payment pages with their provider, expire unpaid requests and resend missed completions';

    public function handle(PaymentReconciler $reconciler): int
    {
        if ($this->option('dry-run')) {
            $preview = $reconciler->preview();
            $this->info(sprintf(
                'Would check %d page(s), give up %d stuck page(s), expire up to %d request(s) and resend %d completion(s).',
                $preview['due'],
                $preview['stuck'],
                $preview['expiring'],
                $preview['completions'],
            ));

            return self::SUCCESS;
        }

        $tally = $reconciler->run();
        Log::info('payments.reconciled', $tally);

        $this->info(sprintf(
            'Checked %d page(s), gave up %d, expired %d request(s), resent %d completion(s), purged %d connection(s).',
            $tally['verified'],
            $tally['abandoned'],
            $tally['expired'],
            $tally['completions'],
            $tally['purged'],
        ));

        return self::SUCCESS;
    }
}
