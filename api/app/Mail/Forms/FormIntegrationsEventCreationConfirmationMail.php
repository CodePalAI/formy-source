<?php

namespace App\Mail\Forms;

use App\Integrations\Handlers\WebhookIntegration;
use App\Mail\OpenFormMail;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Service\Forms\IntegrationFailureExplainer;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;

class FormIntegrationsEventCreationConfirmationMail extends OpenFormMail implements ShouldQueue
{
    use Queueable;
    use SerializesModels;

    public $formIntegration;
    public $form;

    /**
     * Create a new message instance.
     *
     * @return void
     */
    public function __construct(public FormIntegrationsEvent $formIntegrationsEvent)
    {
        $this->formIntegration = $formIntegrationsEvent->integration;
        $this->form = $this->formIntegration->form;
    }

    /**
     * Build the message.
     *
     * @return $this
     */
    public function build()
    {
        $integration = FormIntegration::getIntegration($this->formIntegration->integration_id);
        $integrationNameKey = 'messages.integration.names.' . $this->formIntegration->integration_id;
        $localizedIntegrationName = trans($integrationNameKey);

        // The stored reason is the only record of *why* delivery failed.
        // Leading with the generic message alone left owners with nothing
        // actionable, so translate it into plain guidance and keep the raw
        // vendor string as secondary detail for support.
        $explained = app(IntegrationFailureExplainer::class)
            ->explain($this->extractReason());

        return $this
            ->markdown('mail.form.integrations-event-created', [
                'form' => $this->form,
                'integration_name' => $localizedIntegrationName !== $integrationNameKey
                    ? $localizedIntegrationName
                    : ($integration['name'] ?? ''),
                'error' => $explained['summary'],
                'error_detail' => $explained['detail'],
                'attempts' => $this->extractAttempts(),
                // The listener mails a failing webhook once a day per cause;
                // say so, or a quiet inbox reads as "fixed".
                'mailed_once_a_day' => $this->formIntegration->integration_id === WebhookIntegration::INTEGRATION_ID,
            ])->subject(trans('messages.mail.subject.form_integration_issue', ['title' => $this->form->title]));
    }

    /** How many times a retried delivery was tried before it gave up. */
    private function extractAttempts(): int
    {
        $data = $this->formIntegrationsEvent->data;
        $attempts = is_object($data) ? ($data->attempts ?? null) : (is_array($data) ? ($data['attempts'] ?? null) : null);

        return is_int($attempts) ? $attempts : 1;
    }

    /**
     * `data` is cast to an object, but older rows and other writers may have
     * left an array — read both shapes so the alert never regresses to the
     * generic message just because of the container type.
     */
    private function extractReason(): ?string
    {
        $data = $this->formIntegrationsEvent->data;

        $reason = match (true) {
            is_object($data) => $data->reason ?? null,
            is_array($data) => $data['reason'] ?? null,
            default => null,
        };

        return is_string($reason) ? $reason : null;
    }
}
