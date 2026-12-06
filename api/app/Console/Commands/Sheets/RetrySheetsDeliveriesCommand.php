<?php

namespace App\Console\Commands\Sheets;

use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Service\Integrations\Sheets\SheetsDeliveryResumer;
use Illuminate\Console\Command;

/**
 * The supported way to say "the cause is fixed, send the waiting rows".
 *
 * Owners fix most causes themselves and the product resumes on its own, but
 * some repairs happen outside anything Formy can observe: access restored on
 * Google's side, a tab recreated, a quota lifted. Without a command for those,
 * the only options during a support call are to leave a customer's rows parked
 * forever or to write them by hand into a spreadsheet, and both end the same
 * way.
 *
 * It cannot resend an ambiguous delivery. `requeue()` accepts only the states
 * that carry evidence nothing was written, so the operator running this cannot
 * turn one invoice into six budget lines even by asking it to.
 */
class RetrySheetsDeliveriesCommand extends Command
{
    protected $signature = 'sheets:retry-deliveries
        {--integration= : Only this connection}
        {--dry-run : Report what would be resent without sending anything}';

    protected $description = 'Resend spreadsheet rows that are waiting on a cause that has since been fixed';

    public function handle(SheetsDeliveryResumer $resumer): int
    {
        $integrationId = $this->option('integration');

        if (! $integrationId) {
            $this->error('Pass --integration=<id>. Retrying every connection at once would resend rows whose cause nobody has fixed.');

            return self::FAILURE;
        }

        $integration = FormIntegration::query()->find((int) $integrationId);

        if (! $integration) {
            $this->error("No connection {$integrationId}.");

            return self::FAILURE;
        }

        $waiting = SheetsSubmissionDelivery::query()
            ->where('form_integration_id', $integration->getKey())
            ->whereIn('state', [
                SheetsSubmissionDelivery::STATE_BLOCKED,
                SheetsSubmissionDelivery::STATE_FAILED_SAFE,
            ])
            ->whereNotNull('payload')
            ->count();

        // Rows whose frozen answers passed their retention window can never be
        // resent: re-deriving them from a response that may have changed is
        // exactly what freezing prevents. Say so, rather than letting a silent
        // difference between "waiting" and "resent" look like a bug.
        $expired = SheetsSubmissionDelivery::query()
            ->where('form_integration_id', $integration->getKey())
            ->whereIn('state', [
                SheetsSubmissionDelivery::STATE_BLOCKED,
                SheetsSubmissionDelivery::STATE_FAILED_SAFE,
            ])
            ->whereNull('payload')
            ->count();

        if ($this->option('dry-run')) {
            $this->info("Would resend {$waiting} row(s) on connection {$integration->getKey()}.");
            $this->reportExpired($expired);

            return self::SUCCESS;
        }

        $resumed = $resumer->resumeIntegration($integration);

        $this->info("Resent {$resumed} row(s) on connection {$integration->getKey()}.");
        $this->reportExpired($expired);

        return self::SUCCESS;
    }

    private function reportExpired(int $expired): void
    {
        if ($expired > 0) {
            $this->warn(
                "{$expired} row(s) gave up their frozen answers and cannot be resent. "
                . 'Export the responses instead.'
            );
        }
    }
}
