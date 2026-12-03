<?php

namespace App\Console\Commands\Morning;

use App\Models\Morning\MorningDocumentIssuance;
use App\Service\Morning\MorningIssuanceAlerter;
use App\Service\Morning\MorningTelemetry;
use Illuminate\Console\Command;

/**
 * Resolves Morning issuances that stopped moving.
 *
 * `IssueMorningDocumentJob::failed()` handles the ordinary out-of-band death:
 * the queue notices, calls it, and the row is settled. This command exists for
 * the case where that never happens — the queue itself lost the message, the
 * connection was flushed, `retry_after` never elapsed because the payload was
 * dropped. Nothing in that scenario is holding a reference to the row, so
 * without a sweep it stays non-terminal for good.
 *
 * That matters more here than for most background work, because a stuck row is
 * not merely unfinished, it is *unreachable*: `isRetryable()` is false outside
 * `failed_safe`, the reconciler refuses anything that is not `uncertain`, and
 * the API resource offers no action for `pending` or `processing`. An admin
 * looking at one sees a row that has been "in progress" for a week and no
 * button to press.
 *
 * The two states settle differently, and the difference is the whole point:
 *
 *   - `processing` means the claim was taken, so a provider call may have gone
 *     out and a document may exist. That is `uncertain` — which alerts the
 *     workspace admins and enables the reconcile action that searches Morning
 *     for the reference. It is never `failed_safe`, because `failed_safe`
 *     offers a retry and a retry against an existing document is a duplicate
 *     tax invoice.
 *   - `pending` means the row was written but never claimed, so nothing was
 *     ever sent. That is `failed_safe`: genuinely nothing exists, and a retry
 *     is exactly the right thing to offer.
 *
 * Safe to re-run and safe to run while workers are live: every write is a
 * conditional UPDATE guarded on the state and the age, so a row a worker picks
 * up mid-sweep is either claimed before the update (and skipped) or settled by
 * the sweep (and the worker's own claim then fails).
 */
class RecoverStrandedMorningIssuancesCommand extends Command
{
    protected $signature = 'morning:recover-stranded
        {--processing-minutes=30 : Age after which a claimed row is treated as lost}
        {--pending-minutes=180 : Age after which an unclaimed row is treated as never dispatched}
        {--dry-run : Report what would be settled without writing anything}';

    protected $description = 'Settle Morning issuances left in a non-terminal state by a lost worker';

    public function handle(MorningIssuanceAlerter $alerter, MorningTelemetry $telemetry): int
    {
        $dryRun = (bool) $this->option('dry-run');

        // Generously above any legitimate run. One issuance makes up to five
        // sequential provider calls at a 40s ceiling each, so a slow-but-alive
        // job can occupy a claim for minutes; the threshold has to clear that
        // by enough that this never races a working worker.
        $processingMinutes = max(5, (int) $this->option('processing-minutes'));
        $pendingMinutes = max(15, (int) $this->option('pending-minutes'));

        $processing = $this->settleProcessing($processingMinutes, $dryRun, $alerter, $telemetry);
        $pending = $this->settlePending($pendingMinutes, $dryRun, $telemetry);

        $verb = $dryRun ? 'would settle' : 'settled';
        $this->info("Morning stranded sweep: {$verb} {$processing} processing and {$pending} pending.");

        return self::SUCCESS;
    }

    private function settleProcessing(
        int $minutes,
        bool $dryRun,
        MorningIssuanceAlerter $alerter,
        MorningTelemetry $telemetry,
    ): int {
        $cutoff = now()->subMinutes($minutes);

        $rows = MorningDocumentIssuance::query()
            ->where('state', MorningDocumentIssuance::STATE_PROCESSING)
            ->where(function ($query) use ($cutoff) {
                $query->where('claimed_at', '<', $cutoff)->orWhereNull('claimed_at');
            })
            ->orderBy('id')
            ->get();

        $settled = 0;

        foreach ($rows as $row) {
            $this->line("processing #{$row->id} (claimed {$row->claimed_at})");

            if ($dryRun) {
                $settled++;

                continue;
            }

            // Re-assert the state and the age in the UPDATE itself: between the
            // read above and here, the worker that owns this row may have
            // finished normally.
            $updated = MorningDocumentIssuance::query()
                ->whereKey($row->getKey())
                ->where('state', MorningDocumentIssuance::STATE_PROCESSING)
                ->where(function ($query) use ($cutoff) {
                    $query->where('claimed_at', '<', $cutoff)->orWhereNull('claimed_at');
                })
                ->update([
                    'state' => MorningDocumentIssuance::STATE_UNCERTAIN,
                    'claim_token' => null,
                    'error_code' => 'worker_lost',
                    'error_message' => 'The worker stopped before the outcome was recorded.',
                    'review_reason' => 'uncertain_outcome',
                    'updated_at' => now(),
                ]);

            if ($updated !== 1) {
                continue;
            }

            $settled++;
            $row->refresh();

            $telemetry->issuance(MorningTelemetry::UNCERTAIN, $row, ['code' => 'worker_lost']);
            $alerter->alertUncertain($row);
        }

        return $settled;
    }

    private function settlePending(int $minutes, bool $dryRun, MorningTelemetry $telemetry): int
    {
        $cutoff = now()->subMinutes($minutes);

        // Aged off `updated_at`, not `created_at`, because `requeue()` puts a
        // row back to `pending` without touching `created_at`. A retry from the
        // history screen, or a plan-restore reprocess of a month-old backlog,
        // would otherwise be eligible for this sweep the instant it was queued
        // — and the sweep would win the race whenever the worker had not yet
        // claimed, burning a recoverable row down to `failed_safe` with a
        // reason ("no worker ever picked it up") that is not even true.
        $rows = MorningDocumentIssuance::query()
            ->where('state', MorningDocumentIssuance::STATE_PENDING)
            ->where('updated_at', '<', $cutoff)
            ->orderBy('id')
            ->get();

        $settled = 0;

        foreach ($rows as $row) {
            $this->line("pending #{$row->id} (queued {$row->updated_at})");

            if ($dryRun) {
                $settled++;

                continue;
            }

            $updated = MorningDocumentIssuance::query()
                ->whereKey($row->getKey())
                ->where('state', MorningDocumentIssuance::STATE_PENDING)
                ->where('updated_at', '<', $cutoff)
                ->update([
                    'state' => MorningDocumentIssuance::STATE_FAILED_SAFE,
                    'claim_token' => null,
                    'error_code' => 'never_dispatched',
                    'error_message' => 'The issuance was recorded but no worker ever picked it up.',
                    'updated_at' => now(),
                ]);

            if ($updated !== 1) {
                continue;
            }

            $settled++;
            $telemetry->issuance(MorningTelemetry::FAILED_SAFE, $row->refresh(), ['code' => 'never_dispatched']);
        }

        return $settled;
    }
}
