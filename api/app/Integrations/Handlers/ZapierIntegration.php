<?php

namespace App\Integrations\Handlers;

use App\Integrations\External\AutomationProvider;
use App\Integrations\External\AutomationWebhookSubscription;
use App\Models\Forms\Form;
use App\Service\Zapier\ZapierAvailability;
use Illuminate\Http\Client\RequestException;

/**
 * Deliveries to Formy's Zapier app: one POST per new response, to the hook URL
 * Zapier registered when a Zap with the "New Form Submission" trigger was
 * switched on (`integrations/zapier`).
 *
 * A member of the automation family - the same 10-second bound, payload trim
 * and per-platform failure report as Make - with rules of its own:
 *
 *  - The URL lives under `hook_url`, the key Zapier subscriptions have always
 *    written (AutomationProvider::hookUrlKey).
 *  - Nothing is sent to a workspace the app is not open to yet
 *    (ZapierAvailability), so a Zap switched on during the pilot stops when
 *    its account leaves the list instead of when someone notices.
 *  - Only new responses are sent. The trigger promises a new submission and
 *    Zapier does not de-duplicate hooks, so a correction to a response that
 *    already exists - the respondent's edit link, an owner's fix - would run
 *    every Zap on the form a second time. A respondent sending the form again
 *    onto the record it matches (`database_fields_update`) is a new
 *    submission, and is sent.
 *  - A 410 is Zapier saying the Zap is off and the hook is gone, after an
 *    unsubscribe that never reached Formy. Zapier's REST hook guidance is to
 *    stop sending, so the row is removed exactly as that unsubscribe would
 *    have removed it, instead of failing - and emailing the owner - on every
 *    response from then on.
 */
class ZapierIntegration extends ExternalAutomationIntegration
{
    public static function getValidationRules(?Form $form): array
    {
        // Rows are created by Zapier's subscription and are not edited in
        // Formy (`is_editable: false` in the registry).
        return [];
    }

    protected function getWebhookUrl(): ?string
    {
        $url = $this->integrationData->hook_url ?? null;

        return is_string($url) && $url !== '' ? $url : null;
    }

    public function handle(): void
    {
        if (!ZapierAvailability::allows($this->form->workspace)) {
            $this->skip('zapier_unavailable');

            return;
        }

        // A correction to a response that exists - the respondent's edit link,
        // an owner's fix - is not a new submission. A new submission the form
        // saved onto the record it matches (`database_fields_update`) is: the
        // respondent sent the form again, and that is what the Zap waits for.
        if ($this->event->isEdit && !$this->event->matchedExisting) {
            $this->skip('zapier_edit_not_sent');

            return;
        }

        try {
            parent::handle();
        } catch (RequestException $exception) {
            if ($exception->response->status() !== 410) {
                throw $exception;
            }

            AutomationWebhookSubscription::for(AutomationProvider::Zapier)
                ->unsubscribe($this->form, (string) $this->getWebhookUrl());

            $this->skip('zapier_unsubscribed');
        }
    }

    public static function shapeWebhookData(array $data): array
    {
        $data = parent::shapeWebhookData($data);

        // `pdf_url` stays: a Zap's file step fetches the signed link. The
        // inline copy only makes the delivery heavier than a hook should take.
        unset($data['pdf_base64']);

        return $data;
    }
}
