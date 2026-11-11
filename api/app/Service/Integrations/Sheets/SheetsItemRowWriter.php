<?php

namespace App\Service\Integrations\Sheets;

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Integrations\Google\Sheets\SheetsPreparationFailed;
use App\Integrations\Google\Sheets\TableRowWriteFailed;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use Google\Service\Exception as GoogleServiceException;
use GuzzleHttp\Exception\ConnectException;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Turns one recorded delivery into rows in a spreadsheet.
 *
 * Everything before the append is checked here, and every one of those checks
 * answers the same question: is this delivery still the thing the owner asked
 * for? A connection that was paused, disconnected from Google, or is still
 * having its destination prepared has not failed — it is waiting, and saying
 * so is what lets the owner fix it and get their rows. A connection that was
 * deleted and rebuilt is a different connection, and the old response is not
 * its business.
 *
 * The one thing this class never does is guess. An outcome is only `succeeded`
 * when Google confirmed the write and only `failed_safe` when nothing can have
 * landed. Everything in between is `uncertain`, which is settled by reading
 * the sheet rather than by writing to it again.
 */
class SheetsItemRowWriter
{
    /**
     * How much of a failure message is kept.
     *
     * Long enough to name the cause, short enough that nobody is tempted to
     * treat it as a log: this text is stored on the delivery and shown to the
     * owner, and neither is a place for a Google stack trace.
     */
    public const MESSAGE_LIMIT = 300;

    public function write(SheetsSubmissionDelivery $delivery): SheetsDeliveryOutcome
    {
        if ($delivery->protocol_version === SheetsProtocol::VERSION) {
            return app(SheetsReceiptWriter::class)->write($delivery);
        }
        if ($delivery->protocol_version !== 1) {
            return SheetsDeliveryOutcome::blocked('sheets_protocol_unavailable');
        }
        if (isset($delivery->payload['attachments'])
            || ($delivery->payload['version'] ?? null) === SheetsSubmissionDelivery::ATTACHMENT_PAYLOAD_VERSION) {
            return SheetsDeliveryOutcome::blocked('sheets_protocol_unavailable');
        }
        if (!$delivery->canStillDeliver()) {
            // The frozen answers are gone, so a faithful retry is impossible
            // and an unfaithful one is worse than none.
            return SheetsDeliveryOutcome::cancelled('payload_cleared');
        }

        /** @var FormIntegration|null $integration */
        $integration = $delivery->formIntegration()->with('form', 'provider')->first();

        if (!$integration || $integration->trashed()) {
            return SheetsDeliveryOutcome::cancelled('connection_removed');
        }

        if (!$integration->form) {
            return SheetsDeliveryOutcome::cancelled('form_removed');
        }

        if (SheetsProtocol::isV2($integration) || SheetsProtocol::fenced($integration)) {
            return SheetsDeliveryOutcome::blocked('column_migration_pending');
        }

        if ($integration->status !== FormIntegration::STATUS_ACTIVE) {
            // Pausing stops work that has not started. It does not throw the
            // response away: resuming makes this deliverable again, and the
            // owner is told it is waiting.
            return SheetsDeliveryOutcome::blocked('connection_paused');
        }

        $settings = $this->settings($integration);

        if (!$settings) {
            return SheetsDeliveryOutcome::cancelled('connection_unreadable');
        }

        if ($integration->integration_id !== 'google_sheets' || !$settings->writesItemRows()) {
            // The row layout cannot be changed, so this can only mean the
            // connection was replaced by a different one under the same id.
            return SheetsDeliveryOutcome::cancelled('connection_changed');
        }

        if (!$integration->oauth_id) {
            return SheetsDeliveryOutcome::blocked('google_disconnected');
        }

        if (!$this->destinationReady($integration)) {
            // The destination is prepared by a queued job after the connection
            // is saved, so a response arriving in that window is early, not
            // lost. It waits for that exact tab instead of improvising one.
            return SheetsDeliveryOutcome::blocked('destination_not_ready');
        }

        return $this->append($delivery, $integration, $settings);
    }

    /**
     * Append the delivery's rows and report what Google confirmed.
     *
     * Every failure has to answer one question before anything else: could the
     * rows already be in the sheet? A wrong answer in one direction leaves an
     * owner missing a response; a wrong answer in the other files their
     * invoice twice. So only a failure that provably never reached Google is
     * reported as safe to retry, and everything else is left uncertain for a
     * human or a recheck to settle by reading the sheet.
     */
    protected function append(
        SheetsSubmissionDelivery $delivery,
        FormIntegration $integration,
        SpreadsheetData $settings,
    ): SheetsDeliveryOutcome {
        try {
            $manager = $this->manager($integration);
        } catch (\Throwable $e) {
            // Nothing has been sent yet, so this is safe to try again — an
            // expired token that could not be refreshed is the usual cause and
            // resolves itself once the owner reconnects.
            return $this->safeFailure($delivery, 'google_client_unavailable', $e);
        }

        $answers = $delivery->frozenAnswers();

        if ($answers === null) {
            // The envelope is not one this build knows how to open. Sending
            // what could be salvaged would append a row of blanks over the
            // owner's real data, and an append cannot be undone, so this waits
            // for a reader that understands it instead.
            return SheetsDeliveryOutcome::blocked('payload_unreadable');
        }

        try {
            $written = $manager->submitFrozenRows($delivery);

            if ($delivery->expected_rows !== null && $written !== $delivery->expected_rows) {
                // The rows went out, but not the number this response was
                // registered to produce. Something read the frozen answers
                // differently than the registrar did, so the sheet cannot be
                // called correct and must not be called done: a resend would
                // duplicate whatever did land.
                return SheetsDeliveryOutcome::uncertain(
                    'row_count_mismatch',
                    "Expected {$delivery->expected_rows} rows, wrote {$written}.",
                );
            }

            return SheetsDeliveryOutcome::succeeded($written);
        } catch (SheetsPreparationFailed $e) {
            return $this->preparationFailure($delivery, $e);
        } catch (TableRowWriteFailed $e) {
            // The tab is a Google table and the append into it failed after
            // the request went out. Retrying could file the same rows twice.
            return $this->uncertainFailure($delivery, 'table_write_failed', $e);
        } catch (GoogleServiceException $e) {
            return $this->classifyGoogleFailure($delivery, $e);
        } catch (ConnectException $e) {
            return $this->classifyTransportFailure($delivery, $e);
        } catch (\Throwable $e) {
            return $this->uncertainFailure($delivery, 'unexpected_error', $e);
        }
    }

    private function preparationFailure(SheetsSubmissionDelivery $delivery, SheetsPreparationFailed $error): SheetsDeliveryOutcome
    {
        if (in_array($error->reasonCode, ['connection_removed', 'connection_changed'], true)) {
            return SheetsDeliveryOutcome::cancelled($error->reasonCode);
        }

        $cause = $error->getPrevious();
        if ($error->reasonCode === 'sheets_preparation_failed' && $cause instanceof GoogleServiceException) {
            $status = (int) $cause->getCode();
            if (in_array($status, [400, 401, 403, 404, 429], true)) {
                $outcome = $this->classifyGoogleFailure($delivery, $cause);

                return $outcome->state === SheetsSubmissionDelivery::STATE_BLOCKED
                    ? SheetsDeliveryOutcome::blocked($outcome->errorCode, $this->reason($error))
                    : $outcome;
            }
            if ($status === 408 || ($status >= 500 && $status < 600)) {
                return $this->safeFailure($delivery, 'google_preparation_unavailable', $error);
            }
        }
        if ($error->reasonCode === 'sheets_preparation_failed' && $cause instanceof ConnectException) {
            // Even a timeout is safe here: only preparation ran, never append.
            return $this->safeFailure($delivery, 'network_unreachable', $error);
        }

        return SheetsDeliveryOutcome::blocked($error->reasonCode, $this->reason($error));
    }

    /**
     * Google answered with an error, which means it received the request.
     *
     * The status is the only honest evidence of whether it acted on it. A
     * rejection is proof nothing was written; a server fault or a timeout is
     * proof of nothing at all.
     */
    private function classifyGoogleFailure(
        SheetsSubmissionDelivery $delivery,
        GoogleServiceException $e,
    ): SheetsDeliveryOutcome {
        $status = (int) $e->getCode();

        return match (true) {
            // Refused before doing anything. The request never became a write.
            $status === 400 => $this->safeFailure($delivery, 'rejected_by_google', $e),

            // Waiting states, not failures: reconnecting the account, restoring
            // access, or simply letting the quota window pass makes the same
            // rows deliverable, and the owner is told which one to fix.
            $status === 401 => SheetsDeliveryOutcome::blocked('google_disconnected'),
            $status === 403 => SheetsDeliveryOutcome::blocked('google_permission_denied'),
            $status === 404 => SheetsDeliveryOutcome::blocked('destination_missing'),
            $status === 429 => SheetsDeliveryOutcome::blocked('google_rate_limited'),

            // 5xx can mean the write was applied and the acknowledgement was
            // lost. Treating it as safe is how duplicates get created.
            default => $this->uncertainFailure($delivery, 'google_unavailable', $e),
        };
    }

    /**
     * The request never got an answer.
     *
     * A name that would not resolve or a connection that was refused happened
     * before anything was sent, so those are safe. A timeout is not: the
     * request may have been received, applied, and only the reply lost.
     */
    private function classifyTransportFailure(
        SheetsSubmissionDelivery $delivery,
        ConnectException $e,
    ): SheetsDeliveryOutcome {
        preg_match('/cURL error (\d+)/', $e->getMessage(), $matches);

        $curlError = isset($matches[1]) ? (int) $matches[1] : null;

        // 6: host would not resolve. 7: connection refused. 35: TLS handshake
        // failed. None of them ever delivered a byte of the request.
        return in_array($curlError, [6, 7, 35], true)
            ? $this->safeFailure($delivery, 'network_unreachable', $e)
            : $this->uncertainFailure($delivery, 'no_response_from_google', $e);
    }

    private function safeFailure(
        SheetsSubmissionDelivery $delivery,
        string $code,
        \Throwable $e,
    ): SheetsDeliveryOutcome {
        $this->log('sheets.delivery.failed_safe', $delivery, $code, $e);

        return SheetsDeliveryOutcome::failedSafe($code, $this->reason($e));
    }

    private function uncertainFailure(
        SheetsSubmissionDelivery $delivery,
        string $code,
        \Throwable $e,
    ): SheetsDeliveryOutcome {
        $this->log('sheets.delivery.uncertain', $delivery, $code, $e);

        return SheetsDeliveryOutcome::uncertain($code, $this->reason($e));
    }

    private function log(string $event, SheetsSubmissionDelivery $delivery, string $code, \Throwable $e): void
    {
        Log::warning($event, [
            'delivery_id' => $delivery->id,
            'form_integration_id' => $delivery->form_integration_id,
            'response_ref' => $delivery->response_ref,
            'error_code' => $code,
            'exception' => $e::class,
            'message' => $e->getMessage(),
        ]);
    }

    /**
     * Kept short and free of the payload: this is shown to an owner and stored
     * on the delivery, and neither is a place for someone's answers.
     */
    private function reason(\Throwable $e): string
    {
        return Str::limit(trim($e->getMessage()), self::MESSAGE_LIMIT, '');
    }

    /** A seam, so failure handling can be exercised without Google in front of it. */
    protected function manager(FormIntegration $integration): SpreadsheetManager
    {
        return (new Google($integration))->sheets();
    }

    private function destinationReady(FormIntegration $integration): bool
    {
        return SpreadsheetData::isReady($integration->data);
    }

    private function settings(FormIntegration $integration): ?SpreadsheetData
    {
        try {
            return SpreadsheetData::from((array) $integration->data);
        } catch (\Throwable $e) {
            Log::warning('sheets.delivery.unreadable_settings', [
                'form_integration_id' => $integration->id,
                'message' => $e->getMessage(),
            ]);

            return null;
        }
    }
}
