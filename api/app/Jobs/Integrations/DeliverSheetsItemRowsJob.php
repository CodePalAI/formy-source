<?php

namespace App\Jobs\Integrations;

use App\Models\Integration\SheetsSubmissionDelivery;
use App\Service\Integrations\Sheets\SheetsDeliveryAlerter;
use App\Service\Integrations\Sheets\SheetsDeliveryOutcome;
use App\Service\Integrations\Sheets\SheetsDeliverySuspension;
use App\Service\Integrations\Sheets\SheetsDeliveryTelemetry;
use App\Service\Integrations\Sheets\SheetsItemRowWriter;
use App\Service\Integrations\Sheets\SheetsAttachmentProjection;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\MaxAttemptsExceededException;
use Illuminate\Queue\SerializesModels;
use Throwable;

/**
 * Writes one response's line items to one spreadsheet, at most once, ever.
 *
 * The properties this job has to hold, in order of severity:
 *
 * 1. It appends at most once per delivery row. The claim is a conditional
 *    state transition, so a redelivered message, a second worker, and the
 *    recovery sweep all find the row already out of `pending` and stop.
 * 2. It never retries an append. `$tries = 1` and `$failOnTimeout` keep the
 *    queue from handing the row to another worker after a request went out,
 *    because the queue cannot know whether it landed. A response that becomes
 *    three rows can otherwise become six.
 * 3. An ambiguous outcome is recorded as `uncertain` and left alone. It is
 *    settled by reading the sheet for the delivery's reference — never by
 *    appending again.
 */
class DeliverSheetsItemRowsJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    /**
     * Exactly one attempt. A queue-level retry is indistinguishable from a
     * duplicated set of rows.
     */
    public int $tries = 1;

    /**
     * Above the worker default and deliberately under the queue's
     * `retry_after`. One delivery can spend several round trips at Google —
     * reading the sheet's metadata, reconciling headers, appending — and the
     * 120s default can expire mid-append on a slow but working API, which
     * strands the row for a reason that has nothing to do with the customer.
     */
    public int $timeout = 240;

    public bool $failOnTimeout = true;

    public function __construct(
        public readonly int $deliveryId,
    ) {
    }

    public function handle(
        SheetsItemRowWriter $writer,
        SheetsDeliveryTelemetry $telemetry,
        SheetsDeliveryAlerter $alerter,
    ): void {
        $delivery = SheetsSubmissionDelivery::query()
            ->with(['formIntegration.form'])
            ->find($this->deliveryId);

        if (!$delivery || $delivery->state !== SheetsSubmissionDelivery::STATE_PENDING) {
            return;
        }

        // An operator suspending external delivery wants the writes to stop,
        // not the responses to be lost. The row stays `pending` and the sweep
        // keeps finding it, so everything held back is sent when the switch
        // goes back on rather than quietly reported as delivered.
        if (SheetsDeliverySuspension::active()) {
            $telemetry->delivery(SheetsDeliveryTelemetry::DELIVERY_SUSPENDED, $delivery);

            return;
        }

        if (!app(SheetsAttachmentProjection::class)->prepare($delivery)) {
            if ($delivery->state === SheetsSubmissionDelivery::STATE_BLOCKED) {
                $telemetry->delivery(SheetsDeliveryTelemetry::BLOCKED, $delivery);
                $telemetry->recordIntegrationEvent($delivery);
                if (!in_array($delivery->error_code, [SheetsAttachmentProjection::WAITING, SheetsAttachmentProjection::DISABLED], true)) {
                    $alerter->alertForState($delivery);
                }
            }

            return;
        }

        $token = $delivery->claim();

        if ($token === null) {
            // Someone else owns it.
            return;
        }

        $telemetry->delivery(SheetsDeliveryTelemetry::CLAIMED, $delivery);

        try {
            $outcome = $writer->write($delivery);
        } catch (Throwable $e) {
            // A throw here is not proof that nothing was appended: it may have
            // come after the request went out. Treat it as the ambiguity it is.
            $this->settle($delivery, $token, SheetsDeliveryOutcome::uncertain(
                'job_failed',
                $e->getMessage(),
            ), $telemetry, $alerter);

            throw $e;
        }

        $this->settle($delivery, $token, $outcome, $telemetry, $alerter);
    }

    /**
     * The out-of-band counterpart to the catch above.
     *
     * That catch only runs for a throw inside this call stack. It does not run
     * when the worker is killed around the job — a timeout signal, an OOM
     * kill, a deploy, a reclaimed instance. The row would keep the claim it
     * took and sit in `processing` forever: `tries = 1` means it is never
     * handed out again and no action is offered for a claimed row, so it
     * becomes invisible work — while rows may well be in the customer's sheet,
     * because one of the things a timeout interrupts is the append itself.
     */
    public function failed(?Throwable $exception): void
    {
        // Laravel also calls this without running `handle()` when a message is
        // redelivered past `maxTries`, which with `tries = 1` means any
        // redelivery at all — including one that happens because a perfectly
        // alive job outran the queue's `retry_after`. Settling here would
        // cancel that live worker: this call would null the claim token, and
        // the worker mid-append would find its own `finish()` matching no rows
        // and silently discard a confirmed write. The age-guarded sweep is the
        // right place for that case.
        if ($exception instanceof MaxAttemptsExceededException) {
            return;
        }

        $delivery = SheetsSubmissionDelivery::query()->find($this->deliveryId);

        if (!$delivery || $delivery->state !== SheetsSubmissionDelivery::STATE_PROCESSING) {
            return;
        }

        $token = $delivery->claim_token;

        if ($token === null) {
            return;
        }

        $this->settle(
            $delivery,
            $token,
            SheetsDeliveryOutcome::uncertain('worker_lost', $exception?->getMessage()),
            app(SheetsDeliveryTelemetry::class),
            app(SheetsDeliveryAlerter::class),
        );
    }

    private function settle(
        SheetsSubmissionDelivery $delivery,
        string $token,
        SheetsDeliveryOutcome $outcome,
        SheetsDeliveryTelemetry $telemetry,
        SheetsDeliveryAlerter $alerter,
    ): void {
        $recorded = $delivery->finish($token, $outcome->state, $outcome->attributes());

        if (!$recorded) {
            // Lost the claim while working. Another worker or the sweep owns
            // the outcome now, and overwriting it would be worse than losing
            // this one.
            $telemetry->delivery(SheetsDeliveryTelemetry::CLAIM_LOST, $delivery, [
                'attempted_state' => $outcome->state,
            ]);

            return;
        }

        $telemetry->delivery(
            SheetsDeliveryTelemetry::eventForState($delivery->state),
            $delivery,
        );
        $telemetry->recordIntegrationEvent($delivery);

        // Silence is the one failure this feature cannot survive: an owner
        // watching a sheet that is quietly missing a response finds out from
        // their bookkeeper at the end of the month.
        $alerter->alertForState($delivery);

        if ($outcome->releasesPayload()) {
            $delivery->clearPayload();
        }
    }
}
