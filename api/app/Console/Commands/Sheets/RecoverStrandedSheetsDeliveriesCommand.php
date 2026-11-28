<?php

namespace App\Console\Commands\Sheets;

use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Service\Integrations\Sheets\SheetsDeliveryAlerter;
use App\Service\Integrations\Sheets\SheetsDeliveryResumer;
use App\Service\Integrations\Sheets\SheetsDeliverySuspension;
use App\Service\Integrations\Sheets\SheetsDeliveryTelemetry;
use Illuminate\Console\Command;

/**
 * Picks up spreadsheet deliveries that stopped moving.
 *
 * Two different failures land here, and they are settled in opposite
 * directions because the difference is the whole point:
 *
 *   - `pending` past its age means the row was committed but its job never
 *     ran. Either the dispatch was lost between the database commit and the
 *     queue, or the message was dropped. Nothing was ever sent, so the right
 *     answer is to send it: dispatch again. The delivery still carries the
 *     response exactly as it was submitted, so what lands is what the
 *     respondent filled in, however late.
 *   - `processing` past its age means a claim was taken and the worker never
 *     came back. An append may have gone out, so this is `uncertain` — the
 *     state that turns on a read-only recheck and never offers a retry. It is
 *     never `failed_safe`, because `failed_safe` offers a retry and a retry
 *     against rows that landed is how one invoice becomes six budget lines.
 *
 * A third pass clears frozen answers from settled deliveries. What stays is
 * the evidence — reference, counts, outcome — which holds no answers and must
 * outlive them, because it is what stops an old queued message from writing
 * the same rows a second time.
 *
 * Safe to re-run and safe to run while workers are live: every write is a
 * conditional UPDATE guarded on state and age, so a row a worker picks up
 * mid-sweep is either claimed before the update (and skipped here) or settled
 * here (and the worker's own claim then fails).
 */
class RecoverStrandedSheetsDeliveriesCommand extends Command
{
    protected $signature = 'sheets:recover-deliveries
        {--processing-minutes=30 : Age after which a claimed delivery is treated as lost}
        {--pending-minutes=15 : Age after which an unclaimed delivery is treated as never dispatched}
        {--payload-days=14 : Age after which a settled delivery gives up its frozen answers}
        {--limit=200 : Most rows to touch in one pass}
        {--dry-run : Report what would be settled without writing anything}';

    protected $description = 'Redispatch or settle spreadsheet deliveries left behind by a lost worker';

    public function handle(
        SheetsDeliveryTelemetry $telemetry,
        SheetsDeliveryAlerter $alerter,
        SheetsDeliveryResumer $resumer,
    ): int {
        $dryRun = (bool) $this->option('dry-run');
        $limit = max(1, (int) $this->option('limit'));

        // Generously above any legitimate run. The job's own timeout is 240s,
        // so a slow-but-alive append can hold a claim for minutes; the
        // threshold has to clear that by enough that this never races it.
        $processingMinutes = max(10, (int) $this->option('processing-minutes'));

        // Short, because the cost of being wrong is only a delivery that
        // arrives a few minutes late, and the cost of being slow is a customer
        // watching an empty spreadsheet.
        $pendingMinutes = max(2, (int) $this->option('pending-minutes'));

        $payloadDays = max(1, (int) $this->option('payload-days'));

        $stranded = $this->settleProcessing($processingMinutes, $limit, $dryRun, $telemetry, $alerter);

        // A suspension holds work rather than discarding it, so the sweep stops
        // sending and keeps everything it would have sent. Stranded claims are
        // still settled above: a worker that died mid-append leaves an
        // ambiguity an operator needs to see now, not when the switch returns.
        $redispatched = SheetsDeliverySuspension::active()
            ? 0
            : $this->redispatchPending($pendingMinutes, $limit, $dryRun, $telemetry);

        // Rows parked on a cause that needed nobody: a destination that was
        // still being built, or a connection refused once. Left alone they sit
        // blocked forever even though nothing is wrong any more, and the owner
        // simply finds a gap in their sheet.
        $resumed = $dryRun ? 0 : $resumer->resumeSelfHealing();

        $cleared = $this->clearPayloads($payloadDays, $limit, $dryRun, $telemetry);
        $markers = $dryRun ? 0 : app(\App\Service\Integrations\Sheets\SheetsReceiptReconciler::class)->cleanup(min(25, $limit));

        $verb = $dryRun ? 'would settle' : 'settled';
        $this->info(
            "Sheets delivery sweep: {$verb} {$stranded} stranded, redispatched {$redispatched}, "
            . "resumed {$resumed}, cleared {$cleared} payloads, cleaned {$markers} confirmed markers."
        );

        return self::SUCCESS;
    }

    private function settleProcessing(
        int $minutes,
        int $limit,
        bool $dryRun,
        SheetsDeliveryTelemetry $telemetry,
        SheetsDeliveryAlerter $alerter,
    ): int {
        $cutoff = now()->subMinutes($minutes);

        $rows = SheetsSubmissionDelivery::query()
            ->where('state', SheetsSubmissionDelivery::STATE_PROCESSING)
            ->where('claimed_at', '<', $cutoff)
            ->limit($limit)
            ->get();

        $settled = 0;

        foreach ($rows as $row) {
            if ($dryRun) {
                $settled++;

                continue;
            }

            if ($row->protocol_version === \App\Service\Integrations\Sheets\SheetsProtocol::VERSION
                && $this->settleUnsentReceipt($row, $cutoff)) {
                $settled++;
                continue;
            }

            // Re-checked in the UPDATE so a worker that came back to life
            // between the read and here keeps its claim.
            $updated = SheetsSubmissionDelivery::query()
                ->whereKey($row->getKey())
                ->where('state', SheetsSubmissionDelivery::STATE_PROCESSING)
                ->where('claimed_at', '<', $cutoff)
                ->update([
                    'state' => SheetsSubmissionDelivery::STATE_UNCERTAIN,
                    'claim_token' => null,
                    'error_code' => 'worker_abandoned',
                    'review_reason' => 'worker_abandoned',
                    'updated_at' => now(),
                ]);

            if ($updated === 1) {
                $settled++;

                // The answers cannot help an uncertain delivery: it is settled
                // by reading the sheet, never by sending again.
                $row->refresh()->clearPayload();

                $telemetry->delivery(SheetsDeliveryTelemetry::SWEEP_STRANDED, $row);

                // The owner has to hear about this one from the sweep, because
                // the worker that would have told them is the thing that died.
                $alerter->alertUncertain($row);
            }
        }

        return $settled;
    }

    private function settleUnsentReceipt(SheetsSubmissionDelivery $row, mixed $cutoff): bool
    {
        return \Illuminate\Support\Facades\DB::transaction(function () use ($row, $cutoff): bool {
            \App\Models\Integration\FormIntegration::query()->whereKey($row->form_integration_id)->lockForUpdate()->first();
            $current = SheetsSubmissionDelivery::query()->whereKey($row->id)
                ->where('state', SheetsSubmissionDelivery::STATE_PROCESSING)->where('claimed_at', '<', $cutoff)
                ->lockForUpdate()->first();
            if (!$current) {
                return false;
            }
            $receipt = $current->receipt_id
                ? \App\Models\Integration\SheetsMetadataReservation::find($current->receipt_id) : null;
            if ($receipt && ($receipt->sent_at !== null || $receipt->state !== 'reserved')) {
                return false;
            }
            // The sender CAS shares this lock. Revoke the claim first; a
            // stalled worker returning from preparation can no longer send.
            $current->update([
                'state' => SheetsSubmissionDelivery::STATE_BLOCKED,
                'claim_token' => null, 'error_code' => 'sender_fenced', 'review_reason' => 'sender_fenced',
            ]);
            if ($receipt) {
                app(\App\Service\Integrations\Sheets\SheetsReceiptWriter::class)->reject($receipt);
            }

            return true;
        });
    }

    private function redispatchPending(
        int $minutes,
        int $limit,
        bool $dryRun,
        SheetsDeliveryTelemetry $telemetry,
    ): int {
        $cutoff = now()->subMinutes($minutes);

        $rows = SheetsSubmissionDelivery::query()
            ->where('state', SheetsSubmissionDelivery::STATE_PENDING)
            ->where('created_at', '<', $cutoff)
            ->whereNotNull('payload')
            ->limit($limit)
            ->get();

        $dispatched = 0;

        foreach ($rows as $row) {
            $dispatched++;

            if ($dryRun) {
                continue;
            }

            // Dispatching a second job is safe by construction: whichever one
            // wins the claim does the work and the other returns immediately.
            DeliverSheetsItemRowsJob::dispatch((int) $row->getKey());

            $telemetry->delivery(SheetsDeliveryTelemetry::SWEEP_REDISPATCHED, $row, [
                'age_minutes' => $minutes,
            ]);
        }

        return $dispatched;
    }

    private function clearPayloads(
        int $days,
        int $limit,
        bool $dryRun,
        SheetsDeliveryTelemetry $telemetry,
    ): int {
        $cutoff = now()->subDays($days);

        $rows = SheetsSubmissionDelivery::query()
            ->whereNotNull('payload')
            ->whereNotIn('state', [
                SheetsSubmissionDelivery::STATE_PENDING,
                SheetsSubmissionDelivery::STATE_PROCESSING,
            ])
            ->where(fn ($query) => $query->whereNull('error_code')
                ->orWhereNotIn('error_code', ['sheets_drive_waiting', 'sheets_drive_disabled']))
            ->where('updated_at', '<', $cutoff)
            ->limit($limit)
            ->get();

        $cleared = 0;

        foreach ($rows as $row) {
            if ($dryRun) {
                $cleared++;

                continue;
            }

            if (!$row->clearStalePayload($cutoff)) {
                continue;
            }
            $cleared++;

            $telemetry->delivery(SheetsDeliveryTelemetry::PAYLOAD_CLEARED, $row, [
                'retention_days' => $days,
            ]);
        }

        return $cleared;
    }
}
