<?php

namespace App\Listeners\Billing;

use App\Events\Forms\FormSaved;
use App\Jobs\Billing\StartPlanTrial;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\PlanTrialService;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;

/**
 * Starts the signature-form trial when a form that collects signatures first
 * goes public, in `hybrid` (the default) and `auto` mode. Wherever the trial
 * is offered (`hybrid`, `offer`) it also refreshes the offer the app shows,
 * there and whenever a form is created. See {@see PlanTrialService}.
 *
 * Never for a save made while staff impersonate the account, nor inside
 * {@see PlanTrialService::withoutPublishStart()}; the offer still refreshes.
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
            // The cached offer has to learn that there is now a signature form
            // to offer it for: in `offer` mode the owner starts the trial
            // themselves, and in `hybrid` the offer is the way back if the
            // start below does not happen.
            $this->refreshOffer($form);
        }

        if (! PlanTrialService::startsOnPublish()) {
            return;
        }

        // Publishing that is not the account's own act keeps the trial for the
        // account to earn: a support session must not spend a customer's one
        // trial, and forms made for the account (Fireberry's starters) are not
        // a publish it chose.
        if (PlanTrialService::publishStartHeld() || $this->impersonating()) {
            Log::info('plan_trial.publish_start_skipped', [
                'form_id' => $form->id,
                'reason' => PlanTrialService::publishStartHeld() ? 'held' : 'impersonation',
            ]);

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

    /**
     * Staff acting as the account through an impersonation token. Claims that
     * cannot be read count as impersonation: never start a customer's trial
     * on a doubt.
     */
    private function impersonating(): bool
    {
        try {
            $guard = Auth::guard('api');
            if (! method_exists($guard, 'payload') || ! $guard->check() || $guard->getToken() === null) {
                return false;
            }
        } catch (\Throwable) {
            return false;
        }

        try {
            $payload = $guard->payload();

            return (bool) $payload->get('impersonating')
                || (bool) $payload->get('admin_impersonating')
                || $payload->get('impersonator_id') !== null;
        } catch (\Throwable) {
            return true;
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
