<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Requests\Forms\UpdateSigningStepsRequest;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Services\Messaging\PhoneNumber;
use App\Service\Plans\PlanPolicy;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormRevision;
use App\Service\Payments\PaymentFormConflicts;
use Illuminate\Validation\ValidationException;

/**
 * The owner's view of a form's signing chain.
 *
 * The whole list is replaced in one call rather than patched row by row. A
 * chain is only meaningful as an ordered whole — "manager, then director" is
 * one configuration, not two independent facts — and patching individual rows
 * invites a half-saved chain that routes to the manager and then stops.
 */
class FormSigningStepController extends Controller
{
    public function index(string $id, FormDefinitionOperations $definitions)
    {
        $form = Form::findOrFail((int) $id);
        $this->authorize('view', $form);

        $payload = $definitions->read(request()->user(), $form, fn (Form $locked) => $this->payload($locked));

        return $this->success($payload)->header('ETag', $payload['etag']);
    }

    public function update(UpdateSigningStepsRequest $request, string $id, FormDefinitionOperations $definitions)
    {
        $form = Form::findOrFail((int) $id);
        $this->authorize('update', $form);

        $policy = app(PlanPolicy::class);
        $policy->assertCanUseSigningFlows($form->workspace);

        $data = $request->validated();
        $steps = array_values($data['steps'] ?? []);

        if ($data['signing_flow_enabled'] || collect($steps)->contains('action', FormSigningStep::ACTION_SIGN)) {
            \App\Services\Signing\SigningDocumentPolicy::assertSupported($form);
        }

        $policy->assertCanConfigureSigningSteps($form->workspace, count($steps));

        $payload = $definitions->locked($request->user(), $form, FormRevision::fromRequest($request, $form), function (Form $form) use ($steps, $data, $policy) {
            $policy->assertCanUseSigningFlows($form->workspace);
            $policy->assertCanConfigureSigningSteps($form->workspace, count($steps));
            if ($steps !== [] && (bool) ($data['signing_flow_enabled'] ?? false)) {
                // A round's invitations go out when the response is stored,
                // before the respondent has paid.
                app(PaymentFormConflicts::class)->assertSigningRoundAllowed($form);
            }
            $previousSteps = $form->signingSteps()->get()->keyBy('id');
            $keptIds = [];
            $changed = false;

            foreach ($steps as $index => $step) {
                $mode = $step['assignment_mode'] ?? null;
                $fromField = $mode === FormSigningStep::ASSIGNMENT_FROM_FIELD;
                // Addressed at send time, not configured here. Keeping a
                // stale address on the row would silently win over the actual
                // recipient the moment the mode was switched back.
                $isRecipient = $mode === FormSigningStep::ASSIGNMENT_RECIPIENT;

                $channel = $step['delivery_channel'] ?? FormSigningStep::CHANNEL_EMAIL;
                $usesPhone = in_array($channel, FormSigningStep::PHONE_CHANNELS, true);
                $phoneFromField = $usesPhone && filled($step['assigned_phone_field_id'] ?? null);
                $previous = $previousSteps->get($step['id'] ?? null);
                if (isset($step['id']) && $previous === null) {
                    throw ValidationException::withMessages(["steps.$index.id" => trans('validation.exists', ['attribute' => 'id'])]);
                }
                $verificationDefault = $previous
                    ? $previous->require_identity_verification
                    : false;
                // Omitted keeps what the step already had, so a client that
                // predates the flag cannot silently turn an optional signer
                // back into a required one — or the reverse.
                $optionalDefault = $previous ? (bool) $previous->is_optional : false;

                $attributes = [
                    'routing_order' => $step['routing_order'] ?? ($index + 1),
                    'action' => $step['action'],
                    'assignment_mode' => $step['assignment_mode'],
                    'assigned_email' => $fromField || $isRecipient ? null : ($step['assigned_email'] ?? null),
                    'assigned_name' => $step['assigned_name'] ?? null,
                    'assigned_field_id' => $fromField ? ($step['assigned_field_id'] ?? null) : null,
                    'assigned_locale' => $step['assigned_locale'] ?? null,
                    'delivery_channel' => $channel,
                    // Stored E.164 so the provider never has to guess what
                    // "052-234-5678" means, and so two spellings of the same
                    // mobile compare equal. Cleared entirely when the channel
                    // is email, otherwise a number left behind by an earlier
                    // edit reappears if the owner switches back.
                    'assigned_phone' => $usesPhone && ! $phoneFromField
                        ? PhoneNumber::parse($step['assigned_phone'] ?? null)?->e164
                        : null,
                    'assigned_phone_field_id' => $phoneFromField
                        ? $step['assigned_phone_field_id']
                        : null,
                    'label' => $step['label'] ?? null,
                    'can_request_changes' => (bool) ($step['can_request_changes'] ?? true),
                    'require_identity_verification' => (bool) ($step['require_identity_verification']
                        ?? $verificationDefault),
                    // Only a step addressed from a form field has anything to
                    // be blank, so the flag is cleared with the mode.
                    'is_optional' => $fromField && (bool) ($step['is_optional'] ?? $optionalDefault),
                    'reminder_after_hours' => $step['reminder_after_hours'] ?? null,
                    'expires_after_hours' => $step['expires_after_hours'] ?? null,
                ];
                if ($previous !== null) {
                    $previous->fill($attributes);
                    if ($previous->isDirty()) {
                        $previous->save();
                        $changed = true;
                    }
                    $keptIds[] = $previous->id;
                } else {
                    $keptIds[] = $form->signingSteps()->create($attributes)->id;
                    $changed = true;
                }
            }
            $removed = $form->signingSteps()->whereNotIn('id', $keptIds)->delete();
            if ($changed || $removed > 0) {
                $form->markRelatedDefinitionChanged();
            }

            // A flow with no steps is not a flow. Leaving the flag on would
            // mark every future submission as routing with nobody to route to,
            // which reads on the dashboard as permanently pending.
            $form->forceFill([
                'signing_flow_enabled' => $steps !== [] && (bool) ($data['signing_flow_enabled'] ?? false),
                'signing_flow_settings' => array_merge(
                    $form->signing_flow_settings ?? [],
                    [
                        'notify_respondent' => (bool) ($data['notify_respondent'] ?? true),
                        // An empty tree is stored as null rather than `[]`, so
                        // "the author opened the builder and closed it again"
                        // cannot read back as a rule that routes nothing.
                        'start_conditions' => filled($data['start_conditions'] ?? null)
                            ? $data['start_conditions']
                            : null,
                    ],
                ),
            ])->save();
            return $this->payload($form);
        });

        return $this->success($payload)->header('ETag', $payload['etag']);
    }

    private function payload(Form $form): array
    {
        return [
            'definition_revision' => $form->definition_revision,
            'etag' => $form->definitionEtag(),
            'signing_flow_enabled' => (bool) $form->signing_flow_enabled,
            // The default is intentionally transparent. An owner must opt out
            // explicitly if the respondent should not be told about routing.
            'notify_respondent' => ($form->signing_flow_settings['notify_respondent'] ?? true) === true,
            'start_conditions' => $form->signing_flow_settings['start_conditions'] ?? null,
            'max_steps' => app(PlanPolicy::class)->maxSigningSteps($form->workspace),
            'steps' => $form->signingSteps()
                ->orderBy('routing_order')
                ->orderBy('id')
                ->get()
                ->map(fn (FormSigningStep $step) => $step->toConfigurationArray())
                ->all(),
        ];
    }
}
