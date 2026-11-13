<?php

namespace App\Console\Commands\Payments;

use App\Models\Payments\PaymentConnection;
use App\Service\Payments\PaymentConnections;
use App\Service\Payments\PaymentsAvailability;
use App\Service\Payments\Providers\CredentialCheck;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

/**
 * Once a day: is every stored payment connection still accepted by its
 * provider, and are disconnected credentials gone after their grace period?
 *
 * A business can delete or regenerate its API name inside Cardcom without
 * telling Formy. The check asks Cardcom about a page that does not exist, so
 * it creates nothing and charges nothing; a definite refusal marks the
 * connection broken and emails the workspace admins (once per credentials
 * version), and a later pass clears it. Not reaching Cardcom changes nothing.
 *
 * With the kill switch off no provider is called, but the purge still runs:
 * forgetting credentials is never something to postpone.
 */
class CheckPaymentConnectionsCommand extends Command
{
    protected $signature = 'payments:check-connections
        {--dry-run : List what would be checked and purged without calling the provider or changing anything}';

    protected $description = 'Check stored payment connections with their provider and purge the credentials of disconnected ones';

    /** Upper bound on provider calls in one run. */
    private const MAX_CHECKS = 500;

    public function handle(PaymentConnections $connections): int
    {
        if ($this->option('dry-run')) {
            return $this->dryRun();
        }

        $purged = $connections->purgeRevokedCredentials();
        $tally = [CredentialCheck::OK => 0, CredentialCheck::INVALID => 0, CredentialCheck::INCONCLUSIVE => 0];

        if (PaymentsAvailability::killSwitchOn()) {
            $this->checkable()->each(function (PaymentConnection $connection) use ($connections, &$tally) {
                $outcome = $connections->check($connection)->outcome;
                $tally[$outcome] = ($tally[$outcome] ?? 0) + 1;
            });
        }

        Log::info('payments.connections.checked', [
            'passed' => $tally[CredentialCheck::OK],
            'rejected' => $tally[CredentialCheck::INVALID],
            'inconclusive' => $tally[CredentialCheck::INCONCLUSIVE],
            'purged' => $purged,
            'checks_skipped' => !PaymentsAvailability::killSwitchOn(),
        ]);

        $this->info(sprintf(
            'Checked: %d working, %d refused, %d unreachable. Purged credentials: %d.',
            $tally[CredentialCheck::OK],
            $tally[CredentialCheck::INVALID],
            $tally[CredentialCheck::INCONCLUSIVE],
            $purged,
        ));

        return self::SUCCESS;
    }

    private function dryRun(): int
    {
        $grace = (int) config('payments.cardcom.revoked_credentials_grace_hours', 48);
        $purgeable = PaymentConnection::query()
            ->where('status', PaymentConnection::STATUS_REVOKED)
            ->whereNull('credentials_purged_at')
            ->where('revoked_at', '<=', now()->subHours($grace))
            ->count();

        $checkable = PaymentsAvailability::killSwitchOn() ? $this->checkable()->count() : 0;
        $this->info("Would check {$checkable} connection(s) and purge {$purgeable}.");

        return self::SUCCESS;
    }

    /** Least recently checked first, so a capped run still rotates through everyone. */
    private function checkable()
    {
        return PaymentConnection::query()
            ->whereIn('status', [PaymentConnection::STATUS_VERIFIED, PaymentConnection::STATUS_INVALID, PaymentConnection::STATUS_PENDING])
            ->orderByRaw('last_checked_at IS NOT NULL, last_checked_at ASC, id ASC')
            ->limit(self::MAX_CHECKS)
            ->get();
    }
}
