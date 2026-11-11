<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Service\AI\Prompts\Form\FormNotificationBuilder;
use App\Service\Forms\FormIntegrationGate;
use App\Service\Forms\FormDefinitionOperations;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;

/**
 * Formy: provisions the notification emails the AI generator wrote copy for.
 *
 * The generator runs before the form exists, so it can only produce wording.
 * Recipients depend on the saved form and the owner's plan, so the integrations
 * themselves are assembled and created here, once there is a real form to hang
 * them on.
 */
class AiFormNotificationController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth');
    }

    public function store(Request $request, Form $form)
    {
        return app(FormDefinitionOperations::class)->withLiveForm(
            $request->user(), $form,
            fn (Form $locked) => $this->storeLocked($request, $locked),
            'manageIntegrations',
        );
    }

    private function storeLocked(Request $request, Form $form)
    {
        $this->authorize('manageIntegrations', $form);

        $validated = $request->validate([
            'notifications' => ['required', 'array'],
            'notifications.owner_notification' => ['nullable', 'array'],
            'notifications.owner_notification.subject' => ['nullable', 'string', 'max:2000'],
            'notifications.owner_notification.email_content' => ['nullable', 'string'],
            'notifications.respondent_confirmation' => ['nullable', 'array'],
            'notifications.respondent_confirmation.email_field_id' => ['nullable', 'string'],
            'notifications.respondent_confirmation.subject' => ['nullable', 'string', 'max:2000'],
            'notifications.respondent_confirmation.email_content' => ['nullable', 'string'],
        ]);

        // Re-running the generator, or a retried request, must not stack up
        // duplicate notifications on the same form.
        if (FormIntegration::where('form_id', $form->id)->where('integration_id', 'email')->exists()) {
            return $this->success([
                'message' => trans('messages.integration.created'),
                'created' => 0,
            ]);
        }

        $created = 0;

        foreach (FormNotificationBuilder::build($validated['notifications'], $form, $request->user()) as $integration) {
            try {
                FormIntegrationGate::assert($form, $integration['integration_id']);

                // The plan decides the recipient rules, so prove the payload
                // against them rather than trusting how it was assembled: an
                // integration that fails here would save fine and only break
                // later, when it tries to deliver.
                $rules = FormNotificationBuilder::emailValidationRules($form);

                if ($rules !== []) {
                    Validator::make($integration['settings'], $rules)->validate();
                }

                FormIntegration::create([
                    'form_id' => $form->id,
                    'integration_id' => $integration['integration_id'],
                    'status' => $integration['status'],
                    'data' => $integration['settings'],
                ]);

                $created++;
            } catch (\Throwable $e) {
                // A notification the owner's plan does not allow is not worth
                // failing form creation over - they can add it by hand later.
                Log::info('Skipped AI-generated notification', [
                    'form_id' => $form->id,
                    'integration_id' => $integration['integration_id'],
                    'reason' => $e->getMessage(),
                ]);
            }
        }

        return $this->success([
            'message' => trans('messages.integration.created'),
            'created' => $created,
        ]);
    }
}
