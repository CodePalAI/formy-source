<?php

namespace App\Listeners\Forms;

use App\Events\Models\FormIntegrationsEventCreated;
use App\Integrations\Handlers\WebhookIntegration;
use App\Mail\Forms\FormIntegrationsEventCreationConfirmationMail;
use App\Models\Integration\FormIntegrationsEvent;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;

class FormIntegrationsEventListener implements ShouldQueue
{
    /**
     * Handle the event.
     *
     * @param  object  $event
     * @return void
     */
    public function handle(FormIntegrationsEventCreated $event)
    {
        // Item-row deliveries already have their own throttled owner alerts.
        if (($event->formIntegrationsEvent->data->source ?? null) === 'sheets_delivery') {
            return;
        }

        // SMS is an independent channel. Its failures belong in its history,
        // not in an implicit email notification to the form owner.
        if ($event->formIntegrationsEvent->integration?->integration_id === 'sms') {
            return;
        }

        if ($event->formIntegrationsEvent->status === FormIntegrationsEvent::STATUS_ERROR) {
            $form = $event->formIntegrationsEvent->integration?->form;
            if (!$form) {
                return;
            }
            if (!$this->isFirstWebhookFailureToday($event->formIntegrationsEvent)) {
                return;
            }
            Mail::to($form->creator)->send(new FormIntegrationsEventCreationConfirmationMail($event->formIntegrationsEvent));
        }
    }

    /**
     * A webhook pointed at a dead endpoint fails the same way on every
     * response, so one email per response turns a single wrong URL into an
     * inbox flood, and an owner who learns to filter that mail misses the
     * alert that mattered. It is announced once a day per webhook and cause,
     * as Sheets announces a failing connection; the email says so, and every
     * failure is still listed in the integration's past events.
     */
    private function isFirstWebhookFailureToday(FormIntegrationsEvent $event): bool
    {
        $integration = $event->integration;

        if ($integration?->integration_id !== WebhookIntegration::INTEGRATION_ID) {
            return true;
        }

        $data = $event->data;
        $status = is_object($data) ? ($data->status ?? null) : (is_array($data) ? ($data['status'] ?? null) : null);
        $cause = is_int($status) ? (string) $status : 'unreachable';

        return Cache::add('webhook:failure-mailed:' . $integration->id . ':' . $cause, 1, now()->addDay());
    }
}
