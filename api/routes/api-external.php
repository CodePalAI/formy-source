<?php

/**
 * External API calls
 */

use App\Http\Controllers\Integrations\External\AutomationWebhookController;
use App\Http\Controllers\Integrations\External\CreateSigningRequestController;
use App\Http\Controllers\Integrations\External\FormFieldsController;
use App\Http\Controllers\Integrations\External\ListFormsController;
use App\Http\Controllers\Integrations\External\ListWorkspacesController;
use App\Http\Controllers\Integrations\External\ValidateAuthController;
use App\Http\Controllers\Integrations\Make;
use App\Http\Controllers\Integrations\Zapier;
use App\Integrations\External\AutomationProvider;
use Illuminate\Support\Facades\Route;

Route::prefix('external')
    ->middleware('auth:sanctum')
    ->group(function () {
        /**
         * Zapier.
         *
         * `webhook` and `submissions/recent` are the REST hook trigger of
         * Formy's own Zapier app (`integrations/zapier`): subscribe,
         * unsubscribe and the sample the Zap editor maps against. Until the
         * app is public they are open only to the pilot list
         * (ZapierAvailability); unsubscribing is never refused. The app reads
         * workspaces, forms and fields from the provider-neutral routes below.
         */
        Route::prefix('zapier')->name('zapier.')->group(function () {
            // Documented exception: this only confirms the token is valid
            // (Zapier's "Test" step), so it intentionally has no `ability`
            // middleware — any authenticated token, regardless of scope,
            // may check its own validity.
            Route::get('validate', ValidateAuthController::class)
                ->name('validate');

            // Set and delete webhooks / manage integrations
            Route::middleware('ability:manage-integrations')
                ->name('webhooks.')
                ->group(function () {
                    Route::post('webhook', [Zapier\IntegrationController::class, 'store'])
                        ->name('store');

                    Route::delete('webhook', [Zapier\IntegrationController::class, 'destroy'])
                        ->name('destroy');
                    Route::get('submissions/recent', [Zapier\IntegrationController::class, 'poll'])->name('poll');
                });

            Route::get('workspaces', ListWorkspacesController::class)
                ->middleware('ability:workspaces-read')
                ->name('workspaces');

            Route::get('forms', ListFormsController::class)
                ->middleware('ability:forms-read')
                ->name('forms');
        });

        /**
         * Provider-neutral connection and lookup endpoints.
         *
         * `validate`, `workspaces` and `forms` say nothing about who is
         * asking, and the `zapier/*` copies of them above exist only because
         * OpnForm's published Zapier app pointed there. New callers - Formy's
         * Make and Zapier apps, an HTTP module, an agent holding a token - use
         * these, so nothing has to pretend to be Zapier to read a list of
         * forms.
         */
        Route::get('validate', ValidateAuthController::class)
            ->name('external.validate');

        Route::get('workspaces', ListWorkspacesController::class)
            ->middleware('ability:workspaces-read')
            ->name('external.workspaces');

        Route::get('forms', ListFormsController::class)
            ->middleware('ability:forms-read')
            ->name('external.forms');

        /**
         * Make.
         *
         * `attach`/`detach` are what a Make instant trigger calls when its
         * webhook is created and deleted (switching a scenario off calls
         * neither); `sample` backs the app's deprecated "Get a submission
         * sample" module, kept for scenarios that use it, now that the
         * trigger's mapping panel reads the form's fields instead.
         * Deliberately a mirror of the Zapier trio above rather than a
         * generalisation of it: Zapier's app is published and its request
         * shape is frozen, so folding the two into one parameterised group
         * would put every future Make change one typo away from breaking an
         * integration Formy does not control. The behaviour behind both is
         * shared in `AutomationWebhookSubscription`.
         */
        Route::prefix('make')
            ->name('make.')
            ->middleware('ability:manage-integrations')
            ->group(function () {
                Route::post('webhook', [Make\WebhookController::class, 'attach'])
                    ->name('webhook.attach');

                Route::delete('webhook', [Make\WebhookController::class, 'detach'])
                    ->name('webhook.detach');

                Route::get('submissions/recent', [Make\WebhookController::class, 'sample'])
                    ->name('submissions.recent');
            });

        /**
         * n8n and Activepieces.
         *
         * The same trio for Formy's own connectors on those platforms
         * (`integrations/n8n`, `integrations/activepieces`): their "New
         * Submission" trigger subscribes here when a workflow is switched on
         * and unsubscribes when it is switched off. One group per platform,
         * like Make's and Zapier's, so either request shape can change without
         * touching the other; one controller, because today both are the same
         * Formy-owned contract. `provider` names the integration type the row
         * is created as.
         */
        Route::prefix('n8n')
            ->name('n8n.')
            ->middleware('ability:manage-integrations')
            ->group(function () {
                Route::post('webhook', [AutomationWebhookController::class, 'attach'])
                    ->defaults('provider', AutomationProvider::N8n->value)
                    ->name('webhook.attach');

                Route::delete('webhook', [AutomationWebhookController::class, 'detach'])
                    ->defaults('provider', AutomationProvider::N8n->value)
                    ->name('webhook.detach');

                Route::get('submissions/recent', [AutomationWebhookController::class, 'sample'])
                    ->defaults('provider', AutomationProvider::N8n->value)
                    ->name('submissions.recent');
            });

        Route::prefix('activepieces')
            ->name('activepieces.')
            ->middleware('ability:manage-integrations')
            ->group(function () {
                Route::post('webhook', [AutomationWebhookController::class, 'attach'])
                    ->defaults('provider', AutomationProvider::Activepieces->value)
                    ->name('webhook.attach');

                Route::delete('webhook', [AutomationWebhookController::class, 'detach'])
                    ->defaults('provider', AutomationProvider::Activepieces->value)
                    ->name('webhook.detach');

                Route::get('submissions/recent', [AutomationWebhookController::class, 'sample'])
                    ->defaults('provider', AutomationProvider::Activepieces->value)
                    ->name('submissions.recent');
            });

        /**
         * The fields of a form, for any automation tool drawing a mapping
         * dropdown. Outside the provider groups because nothing about it is
         * provider-specific - the same list serves Make, Zapier and a plain
         * HTTP call.
         */
        Route::get('forms/{form}/fields', FormFieldsController::class)
            ->middleware('ability:forms-read')
            ->name('forms.fields');

        /**
         * Send one already-filled document out for signature.
         *
         * Outside the `zapier` group because it is not a Zapier trigger: it is
         * the plain HTTP call an automation tool of any kind makes when a deal
         * closes and the agreed terms have to reach the client's contract.
         */
        Route::post('forms/{form}/signing-requests', CreateSigningRequestController::class)
            ->middleware('ability:forms-write')
            ->name('forms.signing-requests.store');
    });
