<?php

namespace App\Integrations\Handlers;

use App\Models\Forms\Form;
use App\Rules\PublicWebhookUrlRule;
use App\Service\Observability\AutomationDeliveryReporter;
use App\Service\Security\PublicWebhookUrl;
use Illuminate\Support\Facades\Http;

/**
 * The "paste a webhook URL from an automation platform" family - Make, n8n,
 * Pabbly, Albato and Activepieces.
 *
 * All five shipped as byte-identical copies of the same three methods, with
 * only the provider name in a comment to tell them apart. That is a shape
 * contract, not five decisions: a platform building its field mapping from
 * one payload and receiving another is broken regardless of which platform it
 * is. Keeping the contract in one place is what lets the sample-data endpoint
 * an instant trigger polls promise the same keys a real delivery carries.
 */
abstract class ExternalAutomationIntegration extends AbstractIntegrationHandler
{
    private const DELIVERY_TIMEOUT_SECONDS = 10;

    public static function getValidationRules(?Form $form): array
    {
        return [
            'webhook_url' => ['required', 'url', new PublicWebhookUrlRule()],
            // Where the scenario/workflow itself lives, so the integration row
            // can offer "edit in <platform>" instead of a generic marketing
            // page. Optional, and in practice only ever written by a platform
            // registering its own hook - Make's app, notably, cannot: a
            // webhook's attach is handed its own URL and id and nothing that
            // identifies the scenario around it.
            'provider_url' => 'nullable|url',
        ];
    }

    protected function getWebhookUrl(): ?string
    {
        return $this->integrationData->webhook_url ?? null;
    }

    protected function shouldRun(): bool
    {
        return !is_null($this->getWebhookUrl()) && parent::shouldRun();
    }

    /**
     * A platform's intake endpoint acknowledges and queues; it does not run the
     * scenario before replying. Without a bound, though, this inherits the HTTP
     * client's 30-second default, and `NotifyFormSubmission` is a single job
     * delivering every integration on a submission under a 60-second worker
     * timeout with `failOnTimeout` set. Two slow endpoints on one form is
     * therefore enough to kill the job outright - after some integrations have
     * already delivered and with no retry to finish the rest. Ten seconds is
     * far more than a healthy intake needs and keeps one stalled platform from
     * taking the others down with it.
     */
    public function handle(): void
    {
        if (!$this->shouldRun()) {
            $this->skip('conditions_not_met');

            return;
        }

        $url = $this->getWebhookUrl();

        Http::throw()
            ->timeout(self::DELIVERY_TIMEOUT_SECONDS)
            ->withOptions(PublicWebhookUrl::requestOptions($url))
            ->post($url, $this->getWebhookData());
    }

    public static function shapeWebhookData(array $data): array
    {
        // Deprecated keys that no scenario consumes; sending them only bloats
        // the payload the platform has to map, and `submission` in particular
        // collides visually with the `data` block people actually want.
        unset($data['submission'], $data['message']);

        return $data;
    }

    /**
     * One Sentry issue per platform and failure kind, instead of the shared
     * "Integration failed" line. A failed hop here is a workflow, such as the
     * monday.com guide's Make scenario, that silently stopped receiving
     * responses.
     */
    protected function reportFailure(\Exception $exception, array $diagnosticData): void
    {
        AutomationDeliveryReporter::report($exception, (string) $this->formIntegration->integration_id, [
            'form_id' => $this->form->id,
            'form_integration_id' => $this->formIntegration->id,
            'host' => parse_url((string) $this->getWebhookUrl(), PHP_URL_HOST) ?: null,
        ]);
    }
}
