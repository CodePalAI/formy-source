<?php

namespace App\Http\Controllers\Integrations\Zapier;

use App\Http\Requests\Integration\Zapier\PollSubmissionRequest;
use App\Http\Requests\Zapier\CreateIntegrationRequest;
use App\Http\Requests\Zapier\DeleteIntegrationRequest;
use App\Integrations\External\AutomationProvider;
use App\Integrations\External\AutomationWebhookSubscription;
use App\Service\Zapier\ZapierAvailability;
use Illuminate\Foundation\Auth\Access\AuthorizesRequests;

/**
 * Subscribe / unsubscribe / sample for Formy's Zapier app
 * (`integrations/zapier`): the REST hook trigger "New Form Submission".
 *
 * Zapier calls `store` when a Zap with the trigger is switched on, `destroy`
 * when it is switched off or deleted, and `poll` for the sample the Zap editor
 * shows while the Zap is being set up. The row `store` creates is an ordinary
 * Zapier integration on the form - visible, pausable and deletable in Formy.
 */
class IntegrationController
{
    use AuthorizesRequests;

    public function store(CreateIntegrationRequest $request)
    {
        $form = $request->form();

        $this->authorize('manageIntegrations', $form);

        // After authorization, so a token cannot learn from the answer whether
        // a form it may not see sits in a workspace on the pilot list.
        ZapierAvailability::assertAvailable($form->workspace);

        $integration = $this->subscriptions()->subscribe($request->user(), $form, $request->input('hookUrl'));

        // Echoed back like Make's attach, so the Zap can keep the id of the row
        // it owns and Zapier's logs say which form it subscribed to.
        return response()->json([
            'id' => $integration->id,
            'form_id' => $form->id,
            'form_title' => $form->title,
            'hook_url' => $request->input('hookUrl'),
        ]);
    }

    /**
     * Never gated by availability: switching a Zap off has to work even after
     * the account left the pilot list or the switch was turned off, or the row
     * would outlive the Zap that owned it.
     */
    public function destroy(DeleteIntegrationRequest $request)
    {
        $form = $request->form();

        $this->authorize('manageIntegrations', $form);

        $removed = $this->subscriptions()->unsubscribe($form, $request->input('hookUrl'));

        return response()->json(['removed' => $removed]);
    }

    public function poll(PollSubmissionRequest $request)
    {
        $form = $request->form();

        $this->authorize('manageIntegrations', $form);

        ZapierAvailability::assertAvailable($form->workspace);

        return $this->subscriptions()->sample($form);
    }

    private function subscriptions(): AutomationWebhookSubscription
    {
        return AutomationWebhookSubscription::for(AutomationProvider::Zapier);
    }
}
