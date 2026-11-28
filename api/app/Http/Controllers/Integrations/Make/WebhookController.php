<?php

namespace App\Http\Controllers\Integrations\Make;

use App\Http\Requests\Make\AttachWebhookRequest;
use App\Http\Requests\Make\DetachWebhookRequest;
use App\Http\Requests\Make\SampleSubmissionRequest;
use App\Integrations\External\AutomationProvider;
use App\Integrations\External\AutomationWebhookSubscription;
use Illuminate\Foundation\Auth\Access\AuthorizesRequests;

/**
 * The attach / detach / sample trio a Make instant trigger needs.
 *
 * Make calls `attach` when the "Watch form submissions" trigger's webhook is
 * created, and `detach` only when that webhook is deleted - with its scenario,
 * or from the trigger's webhook field. Switching a scenario off calls neither:
 * the row stays and Make queues the deliveries until the scenario is back on.
 * The row this creates is an ordinary Make integration - identical to one
 * someone pastes in by hand - so deleting the hook in Make leaves nothing
 * behind in Formy, and a suspicious row in Formy can be paused without
 * opening Make.
 */
class WebhookController
{
    use AuthorizesRequests;

    public function attach(AttachWebhookRequest $request)
    {
        $form = $request->form();

        $this->authorize('manageIntegrations', $form);

        $integration = $this->subscriptions()->subscribe(
            $request->user(),
            $form,
            $request->input('hookUrl'),
            $request->input('scenario_url')
        );

        // Echoed back so the scenario can store the row it owns and detach
        // precisely, and so Make's connection panel can show which form it
        // attached to without a second call.
        return response()->json([
            'id' => $integration->id,
            'form_id' => $form->id,
            'form_title' => $form->title,
            'hook_url' => $request->input('hookUrl'),
        ]);
    }

    public function detach(DetachWebhookRequest $request)
    {
        $form = $request->form();

        $this->authorize('manageIntegrations', $form);

        $removed = $this->subscriptions()->unsubscribe($form, $request->input('hookUrl'));

        // A detach for something already gone is a success, not an error:
        // Make retries detach, and a scenario deleted after the owner removed
        // the row by hand would otherwise fail forever with nothing to fix.
        return response()->json(['removed' => $removed]);
    }

    public function sample(SampleSubmissionRequest $request)
    {
        $form = $request->form();

        $this->authorize('manageIntegrations', $form);

        return $this->subscriptions()->sample($form);
    }

    private function subscriptions(): AutomationWebhookSubscription
    {
        return AutomationWebhookSubscription::for(AutomationProvider::Make);
    }
}
