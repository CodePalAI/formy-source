<?php

namespace App\Jobs\Morning;

use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningDocumentIssuance;
use App\Service\Morning\Config\MorningIntegrationSettings;
use App\Service\Morning\MorningAllocation;
use App\Service\Morning\MorningApiException;
use App\Service\Morning\MorningAvailability;
use App\Service\Morning\MorningClient;
use App\Service\Morning\MorningClientMatch;
use App\Service\Morning\MorningClientSynchronizer;
use App\Service\Morning\MorningConfigurationValidator;
use App\Service\Morning\MorningIssuanceAlerter;
use App\Service\Morning\MorningDocumentPayload;
use App\Service\Morning\MorningOutcome;
use App\Service\Morning\MorningPauseNotifier;
use App\Service\Morning\MorningPayloadBuilder;
use App\Service\Morning\MorningTelemetry;
use App\Service\Morning\MorningValueException;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\MaxAttemptsExceededException;
use Illuminate\Queue\SerializesModels;
use Throwable;

/**
 * Issues exactly one Morning document for one issuance row.
 *
 * The safety properties this job must hold, in order of severity:
 *
 * 1. It calls `POST /documents` at most once per row, ever. The claim is a
 *    conditional state transition, so a redelivered job, a second worker, or
 *    a manual reprocess all find the row already out of `pending` and stop.
 * 2. It never retries a create. `$tries = 1` and `$failOnTimeout` guarantee
 *    the queue will not hand this row to another worker after the request
 *    went out, because the queue cannot know whether it landed.
 * 3. An ambiguous outcome is recorded as `uncertain` and left alone. It is
 *    reconciled by searching the provider for the stable reference — never by
 *    issuing again.
 */
class IssueMorningDocumentJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    /**
     * Exactly one attempt. A queue-level retry is indistinguishable from a
     * duplicate invoice.
     */
    public int $tries = 1;

    /**
     * Longer than the worker default, and deliberately under the queue's
     * retry_after. One issuance can spend four round trips at the provider —
     * token exchange, client lookup, client create, document create — each
     * bounded at 10s connect plus 30s request. The 120s worker default can
     * therefore expire *during* POST /documents on a slow but working Morning,
     * which strands the row until the sweep settles it `uncertain` and puts a
     * manual reconciliation in front of the customer for no reason.
     *
     * Must stay below queue.retry_after (300s): above it, the broker hands the
     * same message to a second worker while the first is still posting.
     */
    public int $timeout = 240;

    public bool $failOnTimeout = true;

    public function __construct(
        public readonly int $issuanceId,
    ) {
    }

    public function handle(
        MorningPayloadBuilder $payloadBuilder,
        MorningClientSynchronizer $clientSync,
        MorningClient $client,
        MorningConfigurationValidator $validator,
    ): void {
        $issuance = MorningDocumentIssuance::query()
            ->with(['formIntegration.form.workspace', 'submission'])
            ->find($this->issuanceId);

        if (!$issuance || $issuance->state !== MorningDocumentIssuance::STATE_PENDING) {
            return;
        }

        $token = $issuance->claim();

        if ($token === null) {
            // Someone else owns it.
            return;
        }

        try {
            $this->process($issuance, $token, $payloadBuilder, $clientSync, $client, $validator);
        } catch (Throwable $e) {
            // A crash here is *not* proof that nothing was created: the throw
            // may have come after the provider call. Treat it the same way as
            // any other ambiguity.
            $this->markUncertain($issuance, $token, 'job_failed', $e->getMessage());

            throw $e;
        }
    }

    /**
     * The out-of-band counterpart to the catch in `handle()`.
     *
     * That catch only runs for a throw inside this PHP call stack. It does not
     * run when the worker is killed around the job — a `--timeout` SIGALRM, an
     * OOM kill, a deploy, a Spot reclaim. In those cases the row keeps the
     * claim it took and stays `processing` forever: `tries = 1` means it is
     * never handed out again, `isRetryable()` is false, `reconcile()` refuses
     * anything that is not `uncertain`, and the resource offers no action at
     * all. The row becomes invisible work that only direct database access can
     * clear — while a real, irreversible tax document may well exist, because
     * one of the things a timeout interrupts is `POST /documents` itself.
     *
     * `uncertain` is the honest state for that, and it is the one the rest of
     * the system already knows how to finish: it emails the workspace admins
     * and it turns on the reconcile action that searches Morning for the
     * reference. Marking it `failed_safe` would be a lie that offers a retry,
     * and a retry is how one sale becomes two invoices.
     */
    public function failed(?Throwable $exception): void
    {
        // Laravel also calls this *without running* `handle()` when a message
        // is redelivered past `maxTries` — and with `tries = 1` that means any
        // redelivery at all, which happens whenever a job outruns the queue's
        // `retry_after` while it is still perfectly alive. Settling here would
        // then cancel a live worker: this call would write `uncertain` and null
        // the claim token, and the worker that is mid-`POST /documents` would
        // find its own `finish()` matching zero rows and silently discard a
        // real document id. The sweep, which is age-guarded, is the right place
        // to handle that case.
        if ($exception instanceof MaxAttemptsExceededException) {
            return;
        }

        $issuance = MorningDocumentIssuance::query()->find($this->issuanceId);

        if (!$issuance || $issuance->state !== MorningDocumentIssuance::STATE_PROCESSING) {
            // Already resolved — including by the catch above, which marks the
            // row before rethrowing into this handler.
            return;
        }

        $token = $issuance->claim_token;

        if (!is_string($token) || $token === '') {
            return;
        }

        $this->markUncertain(
            $issuance,
            $token,
            'worker_lost',
            $exception?->getMessage() ?? 'The worker stopped before the outcome was recorded.',
        );
    }

    private function process(
        MorningDocumentIssuance $issuance,
        string $token,
        MorningPayloadBuilder $payloadBuilder,
        MorningClientSynchronizer $clientSync,
        MorningClient $client,
        MorningConfigurationValidator $validator,
    ): void {
        $integration = $issuance->formIntegration;
        $form = $integration?->form;
        $submission = $issuance->submission;

        if (!$integration || !$form || !$submission) {
            $issuance->finish($token, MorningDocumentIssuance::STATE_FAILED_SAFE, [
                'error_code' => 'missing_context',
            ]);

            $this->telemetry()->issuance(MorningTelemetry::FAILED_SAFE, $issuance, ['code' => 'missing_context']);

            return;
        }

        // Re-checked immediately before the provider call, not just when the
        // row was created: entitlement can lapse while a job sits in the queue.
        if (!MorningAvailability::isAvailable($form->workspace)) {
            $issuance->finish($token, MorningDocumentIssuance::STATE_SKIPPED_PLAN, [
                'review_reason' => 'plan_paused',
            ]);

            app(MorningPauseNotifier::class)->notifyOnce($form->workspace);
            $this->telemetry()->issuance(MorningTelemetry::SKIPPED_PLAN, $issuance);

            return;
        }

        // Switching the integration off is the documented way to stop issuing,
        // and the submission listener honours it. The recovery paths do not go
        // through that listener: a retry or a paused-work reprocess reaches
        // this job directly, so without this check an admin could turn Morning
        // off and still have a stale history screen create a permanent
        // document. `formIntegration()` is `withTrashed()`, hence both tests.
        if ($integration->trashed() || $integration->status !== FormIntegration::STATUS_ACTIVE) {
            $issuance->finish($token, MorningDocumentIssuance::STATE_FAILED_SAFE, [
                'error_code' => 'integration_inactive',
            ]);

            $this->telemetry()->issuance(MorningTelemetry::FAILED_SAFE, $issuance, ['code' => 'integration_inactive']);

            return;
        }

        $settings = MorningIntegrationSettings::fromArray($integration->data);
        $connection = $settings->connectionId
            ? MorningConnection::query()
                ->where('workspace_id', $form->workspace_id)
                ->find($settings->connectionId)
            : null;

        $problems = $validator->problems($form, $settings, $connection);

        if ($validator->hasBlockingProblem($problems) || $connection === null) {
            $issuance->finish($token, MorningDocumentIssuance::STATE_FAILED_SAFE, [
                'error_code' => 'configuration_invalid',
                'error_message' => collect($problems)->pluck('code')->implode(', '),
            ]);

            $this->telemetry()->issuance(MorningTelemetry::FAILED_SAFE, $issuance, ['code' => 'configuration_invalid']);
            $this->announceFailure($issuance, trans('messages.morning.failing.reason_configuration'));

            return;
        }

        $reference = MorningPayloadBuilder::buildReference($integration->id, $submission->id);

        try {
            $payload = $payloadBuilder->build($settings, (array) $submission->data, $reference);
        } catch (MorningValueException $e) {
            $issuance->finish($token, MorningDocumentIssuance::STATE_FAILED_SAFE, [
                'error_code' => $e->reason,
                // The reason is the machine-readable half and stays in
                // `error_code`; this column is what a person reads in the audit
                // trail, so it gets the sentence rather than the field path.
                'error_message' => $e->getMessage(),
                'reference' => $reference,
            ]);

            $this->telemetry()->issuance(MorningTelemetry::FAILED_SAFE, $issuance, ['code' => $e->reason]);
            $this->announceFailure($issuance, $e->getMessage());

            return;
        }

        // Everything the audit trail needs is written *before* the provider
        // call, so an ambiguous outcome still has the reference and the hash a
        // reconciliation needs to find the document.
        $issuance->forceFill([
            'reference' => $reference,
            'request_hash' => $payload->requestHash,
            'config_snapshot' => $payload->redacted(),
            'credential_version' => $connection->credential_version,
            'environment' => $connection->environment,
            'morning_connection_id' => $connection->id,
            'document_type' => $settings->documentType,
        ])->save();

        $body = $this->resolveClient($issuance, $token, $clientSync, $connection, $payload);

        if ($body === null) {
            return;
        }

        $this->issue($issuance, $token, $client, $connection, $body, $payload);
    }

    /**
     * @return array<string, mixed>|null the document body, or null if the row
     *                                   was already finished
     */
    private function resolveClient(
        MorningDocumentIssuance $issuance,
        string $token,
        MorningClientSynchronizer $clientSync,
        MorningConnection $connection,
        MorningDocumentPayload $payload,
    ): ?array {
        $body = $payload->body;

        try {
            $resolution = $clientSync->resolve($connection, $payload->clientLookup);
        } catch (MorningApiException $e) {
            // A failed client mutation must block issuance rather than
            // silently change who the document is addressed to.
            $issuance->finish($token, MorningDocumentIssuance::STATE_FAILED_SAFE, [
                'error_code' => $e->errorCode ?? 'client_sync_failed',
                'error_message' => $e->getMessage(),
            ]);

            $this->telemetry()->issuance(MorningTelemetry::FAILED_SAFE, $issuance, ['code' => 'client_sync_failed']);

            // Only a definitive rejection is worth an email. A `RETRYABLE`
            // outcome here is a Morning outage, a reset connection or a 429 —
            // there is nothing in the settings to fix, the next submission will
            // work, and telling a business owner "your form stopped issuing,
            // go and fix it" during a provider blip is both wrong and, because
            // the alert is throttled for a day, would mute the genuine
            // configuration alarm that follows it.
            if ($e->outcome === MorningOutcome::FAILED_SAFE) {
                $this->announceFailure($issuance, $e->getMessage());
            }

            return null;
        } catch (MorningValueException $e) {
            $issuance->finish($token, MorningDocumentIssuance::STATE_FAILED_SAFE, [
                'error_code' => $e->reason,
                'error_message' => $e->getMessage(),
            ]);

            $this->telemetry()->issuance(MorningTelemetry::FAILED_SAFE, $issuance, ['code' => $e->reason]);
            $this->announceFailure($issuance, $e->getMessage());

            return null;
        }

        $issuance->forceFill([
            'client_match' => $resolution->match->value,
            'morning_client_id' => $resolution->clientId,
        ])->save();

        // An ambiguous match still issues — refusing would block the customer's
        // invoicing over a data-quality problem in their own client list — but
        // it issues with inline details and is flagged for review.
        if ($resolution->match === MorningClientMatch::AMBIGUOUS) {
            $issuance->forceFill(['review_reason' => 'ambiguous_client'])->save();
            $this->telemetry()->issuance(MorningTelemetry::CLIENT_AMBIGUOUS, $issuance);
        } else {
            if ($resolution->match === MorningClientMatch::CREATED) {
                $this->telemetry()->issuance(MorningTelemetry::CLIENT_CREATED, $issuance);
            } elseif ($resolution->match === MorningClientMatch::ENRICHED) {
                $this->telemetry()->issuance(MorningTelemetry::CLIENT_ENRICHED, $issuance);
            }

            if ($resolution->clientId !== null) {
                $body['client'] = array_merge($body['client'], ['id' => $resolution->clientId]);
            }
        }

        return $body;
    }

    /**
     * @param array<string, mixed> $body
     */
    private function issue(
        MorningDocumentIssuance $issuance,
        string $token,
        MorningClient $client,
        MorningConnection $connection,
        array $body,
        MorningDocumentPayload $payload,
    ): void {
        try {
            $response = $client->postCreatingDocument($connection, 'documents', $body);
        } catch (MorningApiException $e) {
            if ($e->outcome === MorningOutcome::FAILED_SAFE || $e->outcome === MorningOutcome::RETRYABLE) {
                // Both are positively "no document was created": a definitive
                // rejection, or a request that never reached a create. They
                // differ only in whether fixing the configuration is needed,
                // so both stay retryable by an explicit human action.
                $issuance->finish($token, MorningDocumentIssuance::STATE_FAILED_SAFE, [
                    'error_code' => $e->errorCode ?? 'rejected',
                    'error_message' => $e->getMessage(),
                ]);

                $this->telemetry()->issuance(MorningTelemetry::FAILED_SAFE, $issuance, [
                    'code' => $e->errorCode ?? 'rejected',
                ]);

                // As above: a 429 or a transport failure on the create is not a
                // misconfiguration and must not consume the daily alert slot.
                if ($e->outcome === MorningOutcome::FAILED_SAFE) {
                    $this->announceFailure($issuance, $e->getMessage());
                }

                return;
            }

            $this->markUncertain($issuance, $token, $e->errorCode ?? 'uncertain', $e->getMessage());

            return;
        }

        $documentId = $response['id'] ?? null;

        if (!is_string($documentId) || trim($documentId) === '') {
            $this->markUncertain(
                $issuance,
                $token,
                'malformed_success_response',
                trans('messages.morning.uncertain_outcome'),
            );

            return;
        }

        // A tax invoice whose allocation-number request failed exists and is
        // valid, but the owner has to act (connect the Tax Authority in
        // Morning, check with their accountant), so it needs eyes, not a retry.
        $allocation = MorningAllocation::facts($response, $issuance->document_type !== null ? (int) $issuance->document_type : null);
        $allocationFailed = MorningAllocation::failed($allocation);

        $state = $issuance->review_reason === 'ambiguous_client' || $allocationFailed
            ? MorningDocumentIssuance::STATE_REVIEW_REQUIRED
            : MorningDocumentIssuance::STATE_SUCCEEDED;

        $attributes = array_merge([
            'document_id' => $documentId,
            'document_number' => $this->stringOrNull($response['number'] ?? null),
            'document_url' => $this->documentUrl($response),
            'issued_at' => now(),
            'error_code' => null,
            'error_message' => null,
        ], $allocation);

        // An ambiguous client keeps its own reason; the allocation failure
        // still shows on the row from its own columns.
        if ($allocationFailed && $issuance->review_reason !== 'ambiguous_client') {
            $attributes['review_reason'] = MorningAllocation::REVIEW_REASON;
        }

        // Persisted before anything non-essential happens, so a crash after
        // this point cannot lose the link to a real document.
        $issuance->finish($token, $state, $attributes);

        // Entitlement is clearly back, so a future downgrade is a new episode
        // and should notify again.
        if ($issuance->workspace) {
            app(MorningPauseNotifier::class)->clear($issuance->workspace);
        }

        $this->telemetry()->issuance(
            $state === MorningDocumentIssuance::STATE_REVIEW_REQUIRED
                ? MorningTelemetry::REVIEW_REQUIRED
                : MorningTelemetry::ISSUED,
            $issuance->refresh(),
            [
                'document_number' => $issuance->document_number,
                'review_reason' => $issuance->review_reason,
                'tax_authority_last_error' => $issuance->tax_authority_last_error,
            ],
        );
    }

    private function telemetry(): MorningTelemetry
    {
        return app(MorningTelemetry::class);
    }

    /**
     * Emails the workspace owners that this form has stopped issuing.
     *
     * Only called for the failures a person can actually repair. A deliberate
     * switch-off, or a form that no longer exists, is not a fault to report.
     * The alerter throttles per form integration, so five call sites cannot
     * produce five emails.
     */
    private function announceFailure(MorningDocumentIssuance $issuance, ?string $reason): void
    {
        app(MorningIssuanceAlerter::class)->alertFailing($issuance->refresh(), $reason);
    }

    private function markUncertain(
        MorningDocumentIssuance $issuance,
        string $token,
        string $code,
        string $message,
    ): void {
        $settled = $issuance->finish($token, MorningDocumentIssuance::STATE_UNCERTAIN, [
            'error_code' => $code,
            'error_message' => $message,
            'review_reason' => 'uncertain_outcome',
        ]);

        // If the row did not actually become uncertain — the claim was lost, or
        // it was already settled — then nothing about it is uncertain, and
        // saying so would be worse than silence: it raises the one error-level
        // event that is defined as "wake someone up", emails a business owner
        // that a tax document may or may not exist, and tells them not to
        // re-issue. That is the correct message for a real ambiguous write and
        // a damaging one for a row that is sitting at `succeeded`.
        if (!$settled) {
            return;
        }

        // Deliberately loud: an uncertain fiscal write is the one thing in
        // this integration that a human must look at today, not next sprint.
        $this->telemetry()->issuance(MorningTelemetry::UNCERTAIN, $issuance->refresh(), ['code' => $code]);

        app(MorningIssuanceAlerter::class)->alertUncertain($issuance);
    }

    /**
     * @param array<string, mixed> $response
     */
    private function documentUrl(array $response): ?string
    {
        $url = $response['url']['origin'] ?? ($response['url'] ?? null);

        return is_string($url) && str_starts_with($url, 'https://') ? $url : null;
    }

    private function stringOrNull(mixed $value): ?string
    {
        return is_scalar($value) && (string) $value !== '' ? (string) $value : null;
    }
}
