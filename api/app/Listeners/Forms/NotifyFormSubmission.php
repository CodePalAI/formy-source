<?php

namespace App\Listeners\Forms;

use App\Events\Forms\FormSubmitted;
use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Handlers\WebhookIntegration;
use App\Jobs\Integrations\DeliverWebhookJob;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Integrations\Handlers\AbstractIntegrationHandler;
use App\Service\Integrations\Sheets\SheetsDeliveryRegistrar;
use App\Service\Integrations\Drive\DriveDeliveryRegistrar;
use App\Service\Observability\FailOpenReporter;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\Jobs\SyncJob;
use Illuminate\Support\Facades\Log;

class NotifyFormSubmission implements ShouldBeEncrypted, ShouldQueue
{
    use InteractsWithQueue;

    /**
     * Covers PDF_MAX_WAIT_ATTEMPTS releases (see below) plus a couple of
     * genuine retries. Integration failures are already absorbed by
     * AbstractIntegrationHandler::run(), so this listener throwing at all
     * is rare.
     */
    public int $tries = 12;

    /**
     * The raised $tries above exists purely to fund the PDF wait releases —
     * it must not buy retries of a *delivery* that already started. handle()
     * re-runs every integration from scratch with no idempotency, and this
     * value overrides Horizon's `tries => 1` on the default queue, so a job
     * that overruns the 60s worker timeout mid-send would email the customer
     * all over again. Fail it outright instead.
     */
    public bool $failOnTimeout = true;

    private const PDF_WAIT_SECONDS = 5;

    /** ~30s of waiting before delivering without the artifact. */
    private const PDF_MAX_WAIT_ATTEMPTS = 6;

    /**
     * Sends notification to pre-defined emails on form submissions
     *
     * @param object $event
     * @return void
     */
    public function handle(FormSubmitted $event)
    {
        // The PDF is rendered by a separate queued job (see
        // GenerateSubmissionPdfListener), so on a real queue this listener
        // normally wins the race and every integration that wants the
        // artifact — the email attachment and the webhook payload alike —
        // silently ships without it. Wait for the render to land, then
        // give up and deliver anyway rather than lose the notification.
        if ($this->shouldWaitForSubmissionPdf($event)) {
            $this->release(self::PDF_WAIT_SECONDS);

            return;
        }

        $formIntegrations = $event->form->integrations()->where('status', FormIntegration::STATUS_ACTIVE)->get();
        foreach ($formIntegrations as $formIntegration) {
            // Integrations that own a dedicated runner must never execute
            // here. This listener re-runs every integration from scratch on
            // retry with no submission-level idempotency (see $failOnTimeout
            // above), which is tolerable for notifications and unacceptable
            // for anything that writes irreversible state — an accounting
            // document cannot be un-issued. Those integrations declare
            // `dedicated_runner` in the registry and are executed by their
            // own idempotent job instead.
            if ($this->hasDedicatedRunner($formIntegration)) {
                continue;
            }

            // Formy batch fill: a message kind the owner switched off for this
            // run (owner emails, copies to an answer's address, SMS) is not
            // sent for the responses that run created. Everything else still
            // runs, as it would for any response.
            if (\App\Services\BatchFill\BatchFillMessageKinds::suppressed($event->deliveryContext, $formIntegration)) {
                continue;
            }

            // Isolate each integration. getIntegrationHandler() throws for an
            // unknown integration id, and that throw used to escape the whole
            // listener — so a single unrecognised row failed the job *after*
            // the email integration had already delivered, and every retry
            // (up to $tries) sent the customer another copy.
            try {
                if (app(DriveDeliveryRegistrar::class)->ownsEvent($event, $formIntegration)) {
                    continue;
                }
                // A webhook gets a job of its own: a receiver that is down is
                // retried for a day, and a slow one no longer holds up the
                // email and every other integration queued behind it here.
                if ($formIntegration->integration_id === WebhookIntegration::INTEGRATION_ID) {
                    DeliverWebhookJob::dispatchFor($event, $formIntegration);
                    continue;
                }
                $this->getIntegrationHandler(
                    $event,
                    $formIntegration
                )->run();
            } catch (\Throwable $exception) {
                Log::error('Form integration could not be run', [
                    'form_id' => $event->form->id,
                    'form_integration_id' => $formIntegration->id,
                    'integration_id' => $formIntegration->integration_id,
                    'message' => $formIntegration->integration_id === 'sms'
                        ? 'SMS integration could not be run.'
                        : $exception->getMessage(),
                ]);
            }
        }
    }

    private function hasDedicatedRunner(FormIntegration $formIntegration): bool
    {
        $integration = FormIntegration::getIntegration($formIntegration->integration_id);

        if ((bool) ($integration['dedicated_runner'] ?? false)) {
            return true;
        }

        // Per-connection, not per-integration. Spreadsheet connections that
        // write one row per response are still delivered here and must keep
        // behaving exactly as they always have; only the ones that split a
        // response into several rows are owned by the durable runner, because
        // only those can turn one retry into a duplicated set of amounts.
        return $formIntegration->integration_id === SheetsDeliveryRegistrar::INTEGRATION_ID
            && $this->writesSheetsItemRows($formIntegration);
    }

    private function writesSheetsItemRows(FormIntegration $formIntegration): bool
    {
        try {
            return SpreadsheetData::from((array) $formIntegration->data)->writesItemRows();
        } catch (\Throwable $e) {
            // Unreadable settings are the generic path's problem to report, as
            // they always were. Claiming them here would silence the error.
            return false;
        }
    }

    private function shouldWaitForSubmissionPdf(FormSubmitted $event): bool
    {
        // Dispatched inline (queue.default=sync, or called directly): the
        // renderer has already run, and there is nothing to release onto.
        //
        // A SyncJob is NOT null — the framework wraps queued listeners in one
        // even on the sync connection — but releasing it is a dead end:
        // SyncJob::release() only flips a flag, nothing re-runs the job, and
        // SyncJob::attempts() is hard-coded to 1, so the give-up escape hatch
        // below can never fire either. Waiting here would silently discard
        // the customer's email forever.
        if (!$this->job || $this->job instanceof SyncJob) {
            return false;
        }

        if (!config('pdf.enabled', false)) {
            return false;
        }

        $settings = (array) ($event->form->pdf_settings ?? []);
        if (empty($settings['enabled'])) {
            return false;
        }

        // Only the channels this listener is responsible for. A form that
        // renders PDFs purely for the thank-you page download has nothing
        // to wait for here.
        $wantsArtifact = !empty($settings['attach_to_owner_email'])
            || !empty($settings['attach_to_respondent_email'])
            || !empty($settings['include_in_webhooks']);
        if (!$wantsArtifact) {
            return false;
        }

        $submissionId = $event->data['submission_id'] ?? null;
        if (!$submissionId) {
            return false;
        }

        $submission = FormSubmission::find($submissionId);
        if ($submission === null || !empty($submission->pdf_path)) {
            return false;
        }

        if ($this->attempts() > self::PDF_MAX_WAIT_ATTEMPTS) {
            $this->reportDeliveryWithoutPdf($event, $settings, (int) $submissionId);

            return false;
        }

        return true;
    }

    /**
     * Giving up on the render is the right call: the email and the
     * automations must not wait forever. It is still a failure the owner opted
     * out of, because the email goes without its attachment and an automation,
     * such as the monday.com guide's Make scenario, gets no `pdf_url`. Report
     * it rather than let the waiting simply stop.
     *
     * @param  array<string, mixed>  $settings
     */
    private function reportDeliveryWithoutPdf(FormSubmitted $event, array $settings, int $submissionId): void
    {
        FailOpenReporter::report(
            new \RuntimeException('The submission PDF was not ready after waiting; notifications and integrations were sent without it.'),
            'pdf.delivered_without_artifact',
            'Emails and automations for this response went out without the PDF the form asks for.',
            [
                'form_id' => $event->form->id,
                'submission_id' => $submissionId,
                'attempts' => $this->attempts(),
                'channels' => array_values(array_filter([
                    !empty($settings['attach_to_owner_email']) ? 'owner_email' : null,
                    !empty($settings['attach_to_respondent_email']) ? 'respondent_email' : null,
                    !empty($settings['include_in_webhooks']) ? 'automations' : null,
                ])),
            ]
        );
    }

    public static function getIntegrationHandler(
        FormSubmitted $event,
        FormIntegration $formIntegration
    ): AbstractIntegrationHandler {
        $integration = FormIntegration::getIntegration($formIntegration->integration_id);
        if ($integration && isset($integration['file_name']) && class_exists(
            'App\Integrations\Handlers\\' . $integration['file_name']
        )) {
            $className = 'App\Integrations\Handlers\\' . $integration['file_name'];
            return new $className($event, $formIntegration, $integration);
        }
        throw new \Exception(trans('messages.integration.unknown'));
    }
}
