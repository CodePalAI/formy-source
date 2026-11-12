<?php

namespace App\Integrations\Handlers;

use App\Models\Forms\Form;
use App\Rules\PublicWebhookUrlRule;
use App\Service\Security\PublicWebhookUrl;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

class WebhookIntegration extends AbstractIntegrationHandler
{
    public const INTEGRATION_ID = 'webhook';

    public const EVENT_SUBMISSION_CREATED = 'form.submission.created';

    public const EVENT_SUBMISSION_UPDATED = 'form.submission.updated';

    private const USER_AGENT = 'Formy-Webhooks/1.0';

    /**
     * A Google Apps Script web app, a common receiver here, can take longer
     * than five seconds from a cold start: on 2026-10-01 both deliveries one
     * form made to its script timed out at 5s with nothing received. Ten
     * matches the automation integrations. A receiver slower than this is
     * retried by DeliverWebhookJob rather than waited on.
     */
    private const DELIVERY_TIMEOUT_SECONDS = 10;

    // Headers that should not be customizable for security reasons
    private const BLOCKED_HEADERS = [
        'Authorization',
        'X-Webhook-Signature',
        'X-Formy-Signature',
        'X-Formy-Event',
        'X-Formy-Delivery',
        'Content-Type',
        'Content-Length',
        'Host',
        'Cookie',
        'X-CSRF-Token',
        'X-CSRF-TOKEN',
        'X-Forwarded-For',
        'X-Forwarded-Proto',
        'X-Real-IP',
        'X-Requested-With',
        'Accept-Encoding',
        'Transfer-Encoding',
    ];

    public static function getValidationRules(?Form $form): array
    {
        return [
            'webhook_url' => ['required', 'url', new PublicWebhookUrlRule()],
            'webhook_secret' => 'nullable|string|min:12',
            'webhook_headers' => [
                'nullable',
                'array',
                function ($attribute, $value, $fail) {
                    if (!is_array($value)) {
                        return;
                    }

                    // Check max 10 headers
                    if (count($value) > 10) {
                        $fail(trans('validation.custom.webhook_headers.max'));
                        return;
                    }

                    // Validate each header
                    foreach ($value as $headerName => $headerValue) {
                        // Validate header name
                        if (!is_string($headerName) || empty($headerName)) {
                            $fail(trans('validation.custom.webhook_headers.name_invalid'));
                            return;
                        }

                        // Check header name length
                        if (strlen($headerName) > 255) {
                            $fail(trans('validation.custom.webhook_headers.name_too_long', ['header' => $headerName]));
                            return;
                        }

                        // Check for blocked headers (case-insensitive)
                        if (in_array(strtolower($headerName), array_map('strtolower', self::BLOCKED_HEADERS))) {
                            $fail(trans('validation.custom.webhook_headers.blocked', ['header' => $headerName]));
                            return;
                        }

                        // Validate header value
                        if (!is_string($headerValue)) {
                            $fail(trans('validation.custom.webhook_headers.value_invalid', ['header' => $headerName]));
                            return;
                        }

                        if (strlen($headerValue) > 255) {
                            $fail(trans('validation.custom.webhook_headers.value_too_long', ['header' => $headerName]));
                            return;
                        }
                    }
                }
            ]
        ];
    }

    protected function getWebhookUrl(): ?string
    {
        return $this->integrationData->webhook_url;
    }

    protected function getWebhookSecret(): ?string
    {
        return $this->integrationData->webhook_secret ?? null;
    }

    protected function getWebhookHeaders(): array
    {
        $headers = isset($this->integrationData->webhook_headers) && is_object($this->integrationData->webhook_headers)
            ? (array) $this->integrationData->webhook_headers
            : [];

        // Ensure Content-Type is set
        if (!isset($headers['Content-Type'])) {
            $headers['Content-Type'] = 'application/json';
        }

        return $headers;
    }

    /**
     * Generate HMAC-SHA256 signature for webhook payload
     */
    protected function generateSignature(string $payload): string
    {
        $secret = $this->getWebhookSecret();
        if (!$secret) {
            return '';
        }

        return 'sha256=' . hash_hmac('sha256', $payload, $secret);
    }

    protected function shouldRun(): bool
    {
        return !is_null($this->getWebhookUrl()) && parent::shouldRun();
    }

    /**
     * A single attempt, for callers that run the handler directly. Responses
     * are delivered by DeliverWebhookJob, which retries a receiver that is
     * down; this path records whatever the one attempt did.
     */
    public function handle(): void
    {
        if (!$this->deliver((string) Str::uuid())) {
            $this->skip('conditions_not_met');
        }
    }

    /**
     * Send this response once. Returns false when the integration's own logic
     * filtered the response out, and throws when the receiver could not be
     * reached or refused it. The delivery id is the receiver's idempotency
     * key: every attempt at the same delivery carries the same one.
     */
    public function deliver(string $deliveryId): bool
    {
        if (!$this->shouldRun()) {
            return false;
        }

        $payload = json_encode(
            $this->getWebhookData(),
            JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR
        );
        $url = $this->getWebhookUrl();

        Http::throw()
            ->timeout(self::DELIVERY_TIMEOUT_SECONDS)
            ->withUserAgent(self::USER_AGENT)
            ->withOptions(PublicWebhookUrl::requestOptions($url))
            ->withHeaders($this->buildRequestHeaders($payload, $deliveryId))
            ->withBody($payload, 'application/json')
            ->post($url);

        return true;
    }

    public function eventName(): string
    {
        return $this->event->isEdit ? self::EVENT_SUBMISSION_UPDATED : self::EVENT_SUBMISSION_CREATED;
    }

    /**
     * Build request headers with signature and custom headers. Formy's own
     * headers are applied last, so a stored custom header can never replace
     * them.
     */
    protected function buildRequestHeaders(string $payload, ?string $deliveryId = null): array
    {
        $headers = ['X-Formy-Event' => $this->eventName()];
        if ($deliveryId !== null) {
            $headers['X-Formy-Delivery'] = $deliveryId;
        }

        $secret = $this->getWebhookSecret();
        if ($secret) {
            // Signs the time along with the body, so a receiver can refuse a
            // captured request replayed later. Generated per attempt: a retry
            // is sent now, not when the response arrived.
            $timestamp = now()->getTimestamp();
            $headers['X-Formy-Signature'] = sprintf(
                't=%d,v1=%s',
                $timestamp,
                hash_hmac('sha256', $timestamp . '.' . $payload, $secret)
            );
            // The original body-only signature, kept for receivers built on it.
            $signature = $this->generateSignature($payload);
            $headers['X-Webhook-Signature'] = $signature;
        }

        return array_merge($this->getWebhookHeaders(), $headers);
    }

    public static function formatData(array $data): array
    {
        // Filter and format the integration data
        if (isset($data['data']) && is_array($data['data'])) {
            $filtered = [];

            // Keep only webhook-specific fields
            if (isset($data['data']['webhook_url'])) {
                $filtered['webhook_url'] = $data['data']['webhook_url'];
            }
            if (isset($data['data']['webhook_secret'])) {
                $filtered['webhook_secret'] = $data['data']['webhook_secret'];
            }

            // Convert webhook_headers array to object for consistent storage
            if (isset($data['data']['webhook_headers']) && is_array($data['data']['webhook_headers'])) {
                $filtered['webhook_headers'] = (object) $data['data']['webhook_headers'];
            }

            $data['data'] = $filtered;
        }

        return $data;
    }
}
