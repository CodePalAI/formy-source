<?php

namespace App\Listeners\Billing;

use App\Events\Forms\FormSaved;
use App\Jobs\Billing\StartPlanTrial;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\PlanTrialService;
use Illuminate\Support\Facades\Log;

/**
 * Starts the signature-form trial when a form that collects signatures first
 * goes public, in `auto` mode; in `offer` mode it only refreshes the offer the
 * app shows, there and whenever a form is created. See {@see PlanTrialService}.
 *
 * Not queued itself, for the same reason as AnnounceFormPublished: the
 * transition is only visible on the in-memory model. It hands the grant to
 * {@see StartPlanTrial}, which waits for the form's transaction to commit.
 */
class StartPlanTrialOnSignatureForm
{
    public function handle(FormSaved $event): void
    {
        $form = $event->form;

        if (! PlanTrialService::enabled()) {
            return;
        }

        if (PlanTrialService::offered() && $form->wasRecentlyCreated && ! PlanTrialService::saveOpensSignatureForm($form)) {
            // An account's first form is what lets a plan wall offer the
            // trial (`has_form`); the cached offer would not know for five
            // minutes, which is exactly when the author meets the first wall.
            $this->refreshOffer($form);

            return;
        }

        if (! PlanTrialService::saveOpensSignatureForm($form)) {
            return;
        }

        if (PlanTrialService::offered()) {
            // Nothing is granted: the owner is offered the trial and starts it
            // themselves. The cached offer has to learn that there is now a
            // signature form to offer it for.
            $this->refreshOffer($form);

            return;
        }

        try {
            StartPlanTrial::dispatch((int) $form->id);
        } catch (\Throwable $e) {
            // A queue outage must not fail the save that published the form.
            Log::error('plan_trial.dispatch_failed', ['form_id' => $form->id, 'error' => $e->getMessage()]);
            report($e);
        }
    }

    private function refreshOffer(Form $form): void
    {
        try {
            $workspace = $form->workspace ?? Workspace::find($form->workspace_id);
            $workspace?->owners()->get()->each(fn (User $owner) => $owner->forget('plan_trial_offer'));
        } catch (\Throwable $e) {
            // A stale offer for five minutes is not worth failing a save over.
            Log::warning('plan_trial.offer_refresh_failed', ['form_id' => $form->id, 'error' => $e->getMessage()]);
        }
    }
}
