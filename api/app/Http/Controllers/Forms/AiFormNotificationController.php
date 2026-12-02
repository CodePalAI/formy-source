<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Service\AI\Prompts\Form\FormNotificationBuilder;
use App\Service\Forms\DefaultOwnerNotification;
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

        $existing = FormIntegration::where('form_id', $form->id)->where('integration_id', 'email')->get();
        $defaults = $existing->filter(fn (FormIntegration $integration) => DefaultOwnerNotification::isDefault($integration));

        // Re-running the generator, or a retried request, must not stack up
        // duplicate notifications on the same form. The only email it may
        // replace is the untouched default every new form starts with.
        if ($existing->count() > $defaults->count()) {
            return $this->success([
                'message' => trans('messages.integration.created'),
                'created' => 0,
            ]);
        }

        $built = FormNotificationBuilder::build($validated['notifications'], $form, $request->user());

        if ($built === []) {
            return $this->success([
                'message' => trans('messages.integration.created'),
                'created' => 0,
            ]);
        }

        // A generated owner email says what the default says, in the form's
        // own words, so it takes the default's place rather than doubling it.
        $ownerEmail = $request->user()->email;
        $isOwnerNotification = fn (array $integration) => ($integration['settings']['send_to'] ?? null) === $ownerEmail;
        $replacesDefault = $defaults->isNotEmpty() && collect($built)->contains($isOwnerNotification);

        if ($replacesDefault) {
            $defaults->each->delete();
        }

        $created = 0;
        $ownerCreated = false;

        foreach ($built as $integration) {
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
                $ownerCreated = $ownerCreated || $isOwnerNotification($integration);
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

        if ($replacesDefault && ! $ownerCreated) {
            // The generated owner email could not be saved: the owner still
            // hears about new responses.
            app(DefaultOwnerNotification::class)->attach($form, $request->user());
        }

        return $this->success([
            'message' => trans('messages.integration.created'),
            'created' => $created,
        ]);
    }
}
