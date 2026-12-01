<?php

namespace App\Http\Controllers\Integrations\External;

use App\Http\Requests\External\AttachAutomationWebhookRequest;
use App\Http\Requests\External\AutomationSampleRequest;
use App\Http\Requests\External\DetachAutomationWebhookRequest;
use App\Integrations\External\AutomationProvider;
use App\Integrations\External\AutomationWebhookSubscription;
use Illuminate\Foundation\Auth\Access\AuthorizesRequests;
use Illuminate\Http\Request;

/**
 * Subscribe / unsubscribe / sample for Formy's n8n node and Activepieces piece
 * (`integrations/n8n`, `integrations/activepieces`).
 *
 * The platform calls `attach` when a workflow with the connector's "New
 * Submission" trigger is switched on (or, in n8n, while it listens for a test
 * event), `detach` when it is switched off or deleted, and `sample` for a
 * delivery-shaped example. The row `attach` creates is an ordinary `n8n` or
 * `activepieces` integration on the form - visible, pausable and deletable in
 * Formy - and the routes name which of the two it is (`provider`).
 */
class AutomationWebhookController
{
    use AuthorizesRequests;

    public function attach(AttachAutomationWebhookRequest $request)
    {
        $form = $request->form();

        $this->authorize('manageIntegrations', $form);

        $hookUrl = (string) $request->validated('hookUrl');
        $integration = $this->subscriptions($request)->subscribe(
            $request->user(),
            $form,
            $hookUrl,
            $request->validated('workflow_url'),
        );

        return response()->json([
            'id' => $integration->id,
            'form_id' => $form->id,
            'form_title' => $form->title,
            'hook_url' => $hookUrl,
        ]);
    }

    /**
     * Removing something already gone is a success: a workflow deleted after
     * the owner removed the row by hand would otherwise fail to switch off
     * forever, with nothing left to fix.
     */
    public function detach(DetachAutomationWebhookRequest $request)
    {
        $form = $request->form();

        $this->authorize('manageIntegrations', $form);

        $removed = $this->subscriptions($request)->unsubscribe($form, (string) $request->validated('hookUrl'));

        return response()->json(['removed' => $removed]);
    }

    public function sample(AutomationSampleRequest $request)
    {
        $form = $request->form();

        $this->authorize('manageIntegrations', $form);

        return $this->subscriptions($request)->sample($form);
    }

    /**
     * Only the two connectors. Zapier and Make keep controllers of their own,
     * because Zapier's subscriptions are gated by its pilot list and Make's
     * request shape is frozen in a deployed app.
     */
    private function subscriptions(Request $request): AutomationWebhookSubscription
    {
        $provider = match ($request->route('provider')) {
            AutomationProvider::N8n->value => AutomationProvider::N8n,
            AutomationProvider::Activepieces->value => AutomationProvider::Activepieces,
        };

        return AutomationWebhookSubscription::for($provider);
    }
}
