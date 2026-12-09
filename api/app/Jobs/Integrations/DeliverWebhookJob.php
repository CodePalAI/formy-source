<?php

namespace App\Jobs\Integrations;

use App\Events\Forms\FormSubmitted;
use App\Integrations\Handlers\WebhookIntegration;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Service\Observability\AutomationDeliveryReporter;
use App\Service\Security\UnresolvedWebhookHostException;
use GuzzleHttp\Exception\TransferException;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\Jobs\SyncJob;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Delivers one response to one webhook, and keeps trying while the receiver
 * is down, slow or rate limiting, on the schedule /features/webhooks
 * publishes.
 *
 * Every attempt is rebuilt from the integration as it is now and the stored
 * answers, so an owner who fixes the URL or the secret gets the pending
 * retries delivered there, file links are signed afresh, and a response or
 * an integration deleted in the meantime is not sent at all. The delivery id
 * stays the same on every attempt, so the receiver can drop a duplicate.
 *
 * Only the outcome is recorded: one success, or one failure, which emails the
 * owner once, after the last attempt or a refusal that retrying cannot fix.
 */
class DeliverWebhookJob implements ShouldBeEncrypted, ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    /** When each attempt is made, in seconds after the first one. */
    public const ATTEMPT_SCHEDULE = [0, 30, 120, 600, 3600, 14400, 43200, 86400];

    /** Statuses that mean "not now" rather than "never". */
    private const RETRYABLE_STATUSES = [408, 425, 429];

    /** Equal to the number of entries in ATTEMPT_SCHEDULE. */
    public int $tries = 8;

    public int $timeout = 30;

    public bool $deleteWhenMissingModels = true;

    public function __construct(
        public Form $form,
        public array $answers,
        public array $meta,
        public bool $isEdit,
        public int $formIntegrationId,
        public string $deliveryId,
    ) {
    }

    /**
     * Seconds the worker waits before the next attempt when one dies before
     * handle() could settle it: a database outage, or a worker still on the
     * previous release that cannot load this class while a deploy rolls. The
     * queue's default is to try again at once, and that burns every attempt
     * within a second and fails the job where failed() cannot run, so no
     * event or email ever records it. The gaps travel in the job's payload,
     * which is what lets that older worker honour them.
     *
     * @return list<int>
     */
    public function backoff(): array
    {
        return array_map(
            fn (int $attempt) => self::ATTEMPT_SCHEDULE[$attempt] - self::ATTEMPT_SCHEDULE[$attempt - 1],
            range(1, count(self::ATTEMPT_SCHEDULE) - 1),
        );
    }

    public static function dispatchFor(FormSubmitted $event, FormIntegration $integration): void
    {
        static::dispatch(
            $event->form,
            $event->data,
            $event->meta,
            $event->isEdit,
            (int) $integration->id,
            (string) Str::uuid(),
        );
    }

    public function handle(): void
    {
        $integration = $this->webhookIntegration();
        if (!$integration || $this->form->trashed() || $this->responseWasDeleted()) {
            return;
        }

        $attempt = max(1, $this->attempts());

        // Paused while a retry was waiting. Say so in its history, so the
        // response is not simply missing at the receiver with no trace.
        if ($integration->status !== FormIntegration::STATUS_ACTIVE) {
            $integration->events()->create([
                'status' => FormIntegrationsEvent::STATUS_SKIPPED,
                'data' => ['reason' => 'integration_inactive', 'delivery_id' => $this->deliveryId],
            ]);

            return;
        }

        $handler = new WebhookIntegration(
            new FormSubmitted($this->form, $this->answers, $this->meta, [], $this->isEdit),
            $integration,
            FormIntegration::getIntegration(WebhookIntegration::INTEGRATION_ID) ?? [],
        );

        try {
            $delivered = $handler->deliver($this->deliveryId);
        } catch (Throwable $exception) {
            $this->settleFailure($integration, $handler, $exception, $attempt);

            return;
        }

        if (!$delivered) {
            $integration->events()->create([
                'status' => FormIntegrationsEvent::STATUS_SKIPPED,
                'data' => ['reason' => 'conditions_not_met'],
            ]);

            return;
        }

        $integration->events()->create([
            'status' => FormIntegrationsEvent::STATUS_SUCCESS,
            'data' => $this->outcome($attempt) + ($attempt > 1 ? ['reason' => 'delivered_after_retry'] : []),
        ]);
    }

    /**
     * The worker died mid-attempt, an attempt ran past the job timeout, or one
     * threw before it could settle (see backoff()), more often than the
     * schedule allows. A failed delivery itself never reaches here: handle()
     * settles every failure it sees.
     */
    public function failed(?Throwable $exception): void
    {
        $integration = FormIntegration::query()->whereKey($this->formIntegrationId)->first();
        if (!$integration) {
            return;
        }

        $integration->events()->create([
            'status' => FormIntegrationsEvent::STATUS_ERROR,
            'data' => [
                'message' => trans('messages.integration.delivery_failed'),
                'reason' => Str::limit((string) $exception?->getMessage(), 500),
            ] + $this->outcome($this->job ? max(1, $this->attempts()) : count(self::ATTEMPT_SCHEDULE)),
        ]);
    }

    /**
     * A receiver that could not be reached, timed out, failed on its side or
     * asked us to slow down may well accept the same request later. One that
     * answered 4xx refused this request, and the owner should hear now rather
     * than in a day.
     */
    public static function isRetryable(Throwable $exception): bool
    {
        if ($exception instanceof RequestException) {
            $status = $exception->response->status();

            return $status >= 500 || in_array($status, self::RETRYABLE_STATUSES, true);
        }

        return $exception instanceof ConnectionException
            || $exception instanceof TransferException
            || $exception instanceof UnresolvedWebhookHostException;
    }

    /**
     * Seconds to wait before the given attempt. Up to a tenth later than the
     * schedule, so the retries piled up during a receiver's outage do not all
     * land in the same second when it comes back.
     */
    public static function delayBeforeAttempt(int $attempt): int
    {
        $gap = self::ATTEMPT_SCHEDULE[$attempt - 1] - self::ATTEMPT_SCHEDULE[$attempt - 2];

        return $gap + random_int(0, intdiv($gap, 10));
    }

    /**
     * Why an attempt failed, as the log may carry it.
     *
     * A refusal's message ends with the start of the receiver's answer, and
     * the receiver is whoever the owner pointed the webhook at: a line break
     * there would write a log line of its choosing. So a refusal is logged by
     * its status alone (the owner's integration history keeps the answer), and
     * any other reason on one line. The URL the transport quotes leaves as its
     * host only: the rest of a webhook URL is the credential (FORMY-PHP-3H).
     */
    private static function loggedReason(Throwable $exception): string
    {
        if ($exception instanceof RequestException) {
            return 'HTTP request returned status code '.$exception->response->status();
        }

        $reason = AutomationDeliveryReporter::redactUrls($exception->getMessage());

        $oneLine = preg_replace('/[\p{Cc}\p{Zl}\p{Zp}]+/u', ' ', $reason)
            ?? (string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', $reason);

        return Str::limit(trim($oneLine), 500);
    }

    private function settleFailure(
        FormIntegration $integration,
        WebhookIntegration $handler,
        Throwable $exception,
        int $attempt,
    ): void {
        $context = [
            'form_id' => $this->form->id,
            'integration_id' => $integration->id,
            'delivery_id' => $this->deliveryId,
            'attempt' => $attempt,
            'status' => $exception instanceof RequestException ? $exception->response->status() : null,
            'message' => self::loggedReason($exception),
        ];

        if (self::isRetryable($exception) && $this->canRetry($attempt)) {
            Log::warning('Webhook delivery attempt failed, retrying', $context);
            $this->release(self::delayBeforeAttempt($attempt + 1));

            return;
        }

        $integration->events()->create([
            'status' => FormIntegrationsEvent::STATUS_ERROR,
            'data' => ($exception instanceof \Exception
                ? $handler->extractEventDataFromException($exception)
                : ['message' => trans('messages.integration.delivery_failed')]) + $this->outcome($attempt),
        ]);
        Log::error('Integration failed', $context);

        // A refusal or an outage is the receiver's business. Anything else is
        // ours, and should not wait for a customer to forward the email.
        if (!self::isRetryable($exception) && !$exception instanceof RequestException
            && !$exception instanceof \InvalidArgumentException) {
            report($exception);
        }
    }

    /**
     * The sync queue runs a job once and cannot hold it back for later, so
     * there the first attempt is also the last.
     */
    private function canRetry(int $attempt): bool
    {
        return $this->job !== null
            && !$this->job instanceof SyncJob
            && $attempt < count(self::ATTEMPT_SCHEDULE);
    }

    /** Null once deleted or moved to another form since the response arrived. */
    private function webhookIntegration(): ?FormIntegration
    {
        return FormIntegration::query()
            ->whereKey($this->formIntegrationId)
            ->where('form_id', $this->form->id)
            ->where('integration_id', WebhookIntegration::INTEGRATION_ID)
            ->first();
    }

    /** Deleted answers are not delivered, however many retries were left. */
    private function responseWasDeleted(): bool
    {
        $submissionId = $this->answers['submission_id'] ?? null;

        return is_numeric($submissionId) && !FormSubmission::query()
            ->whereKey((int) $submissionId)
            ->where('form_id', $this->form->id)
            ->exists();
    }

    /** @return array{delivery_id: string, attempts: int} */
    private function outcome(int $attempts): array
    {
        return ['delivery_id' => $this->deliveryId, 'attempts' => $attempts];
    }
}
