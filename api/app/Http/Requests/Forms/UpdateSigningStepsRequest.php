<?php

namespace App\Http\Requests\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Services\Messaging\PhoneNumber;
use App\Rules\IntegrationLogicRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

/**
 * Validation for a form's signing chain.
 *
 * Everything here is about one failure: a chain that looks configured but
 * cannot actually route. Those failures do not surface at save time — they
 * surface days later, when a real document reaches a step with no recipient
 * and stops, with the owner believing a manager is just being slow.
 */
class UpdateSigningStepsRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'signing_flow_enabled' => ['required', 'boolean'],
            'notify_respondent' => ['nullable', 'boolean'],
            // What happens when a round ends: whether the parties get the
            // signed PDF, whether the respondent hears how it ended, and which
            // answer holds the respondent's address (null picks it
            // automatically). Each is only written when the request sends it.
            'send_signed_copy' => ['nullable', 'boolean'],
            'respondent_outcome_email' => ['nullable', 'boolean'],
            'respondent_email_field_id' => ['nullable', 'string', 'max:64'],
            // The owner's rule for when a response is worth routing. Validated
            // with the same rule the integrations use: an unrecognised
            // operator reaches the checker as an exception, and this rule runs
            // on the public submission path where an exception means a lost
            // response rather than a warning.
            'start_conditions' => ['nullable', 'array', new IntegrationLogicRule()],
            'steps' => ['present', 'array', 'max:20'],
            'steps.*.id' => ['nullable', 'integer'],
            'steps.*.routing_order' => ['nullable', 'integer', 'min:1'],
            'steps.*.action' => ['required', 'string', 'in:' . implode(',', FormSigningStep::ACTIONS)],
            'steps.*.assignment_mode' => ['required', 'string', 'in:' . implode(',', FormSigningStep::ASSIGNMENT_MODES)],
            'steps.*.assigned_email' => ['nullable', 'email:filter', 'max:255'],
            'steps.*.assigned_name' => ['nullable', 'string', 'max:120'],
            'steps.*.assigned_field_id' => ['nullable', 'string', 'max:64'],
            'steps.*.assigned_locale' => ['nullable', 'string', 'in:he,en'],
            'steps.*.delivery_channel' => ['nullable', 'string', 'in:' . implode(',', FormSigningStep::CHANNELS)],
            'steps.*.assigned_phone' => ['nullable', 'string', 'max:32'],
            'steps.*.assigned_phone_field_id' => ['nullable', 'string', 'max:64'],
            'steps.*.label' => ['nullable', 'string', 'max:120'],
            'steps.*.can_request_changes' => ['nullable', 'boolean'],
            'steps.*.require_identity_verification' => ['nullable', 'boolean'],
            'steps.*.is_optional' => ['sometimes', 'boolean'],
            'steps.*.stamp' => ['sometimes', 'nullable', 'string', 'in:' . implode(',', \App\Services\Signature\SignatureStamps::MODES)],
            'steps.*.reminder_after_hours' => ['nullable', 'integer', 'min:1', 'max:8760'],
            'steps.*.expires_after_hours' => ['nullable', 'integer', 'min:1', 'max:8760'],
        ];
    }

    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator) {
            // The same dead end as a step pointed at a deleted field: the
            // respondent would quietly never hear how the round ended.
            $respondentFieldId = $this->input('respondent_email_field_id');
            if (is_string($respondentFieldId) && $respondentFieldId !== '') {
                $respondentFieldIds = $this->emailFieldIds();
                if ($respondentFieldIds !== null && ! in_array($respondentFieldId, $respondentFieldIds, true)) {
                    $validator->errors()->add(
                        'respondent_email_field_id',
                        trans('messages.signing.step_field_missing')
                    );
                }
            }

            $steps = $this->input('steps', []);

            if (! is_array($steps)) {
                return;
            }

            $emailFieldIds = $this->emailFieldIds();
            $phoneFieldIds = $this->phoneFieldIds();
            $seenFixedEmails = [];

            foreach ($steps as $index => $step) {
                $mode = $step['assignment_mode'] ?? null;

                // Optional means "skip me when my address field is blank". A
                // fixed address or the batch recipient is never blank, so the
                // flag on any other mode would promise a skip that can never
                // happen.
                if (filter_var($step['is_optional'] ?? false, FILTER_VALIDATE_BOOLEAN)
                    && $mode !== FormSigningStep::ASSIGNMENT_FROM_FIELD) {
                    $validator->errors()->add(
                        "steps.$index.is_optional",
                        trans('messages.signing.step_optional_needs_field')
                    );
                }

                if ($mode === FormSigningStep::ASSIGNMENT_FIXED && blank($step['assigned_email'] ?? null)) {
                    $validator->errors()->add(
                        "steps.$index.assigned_email",
                        trans('messages.signing.step_email_required')
                    );
                }

                if ($mode === FormSigningStep::ASSIGNMENT_FROM_FIELD) {
                    $fieldId = $step['assigned_field_id'] ?? null;

                    if (blank($fieldId)) {
                        $validator->errors()->add(
                            "steps.$index.assigned_field_id",
                            trans('messages.signing.step_field_required')
                        );
                    } elseif ($emailFieldIds !== null && ! in_array($fieldId, $emailFieldIds, true)) {
                        // Pointing a step at a deleted or non-email field is
                        // the most common way a chain silently dead-ends: the
                        // form saves cleanly and fails only on a real
                        // submission, days later.
                        $validator->errors()->add(
                            "steps.$index.assigned_field_id",
                            trans('messages.signing.step_field_missing')
                        );
                    }
                }

                // A phone channel with nowhere to send is the same class of
                // silent dead-end as a step pointed at a deleted email field:
                // the form saves cleanly and fails only on a real submission,
                // days later, when a manager never hears about a document.
                $channel = $step['delivery_channel'] ?? FormSigningStep::CHANNEL_EMAIL;

                if (in_array($channel, FormSigningStep::PHONE_CHANNELS, true)) {
                    $hasFixedPhone = filled($step['assigned_phone'] ?? null);
                    $hasPhoneField = filled($step['assigned_phone_field_id'] ?? null);

                    if (! $hasFixedPhone && ! $hasPhoneField) {
                        $validator->errors()->add(
                            "steps.$index.assigned_phone",
                            trans('messages.signing.step_phone_required')
                        );
                    }

                    // Reject an unusable number here rather than at send time.
                    // A number that cannot receive the step's channel would
                    // otherwise surface only from a chain that appeared to be
                    // delivered. SMS is the discriminating case: a landline
                    // holding a WhatsApp Business account is a perfectly good
                    // destination for a WhatsApp step.
                    if ($hasFixedPhone
                        && ! PhoneNumber::isValidForChannel($step['assigned_phone'], $channel)) {
                        $validator->errors()->add(
                            "steps.$index.assigned_phone",
                            trans($channel === FormSigningStep::CHANNEL_SMS
                                ? 'messages.signing.step_phone_not_sms'
                                : 'messages.signing.step_phone_invalid')
                        );
                    }

                    if ($hasPhoneField && $phoneFieldIds !== null
                        && ! in_array($step['assigned_phone_field_id'], $phoneFieldIds, true)) {
                        $validator->errors()->add(
                            "steps.$index.assigned_phone_field_id",
                            trans('messages.signing.step_phone_field_missing')
                        );
                    }
                }

                if ($mode === FormSigningStep::ASSIGNMENT_FIXED && filled($step['assigned_email'] ?? null)) {
                    $email = mb_strtolower(trim($step['assigned_email']));
                    $order = $step['routing_order'] ?? ($index + 1);
                    $key = $order . '|' . $email;

                    // The same person twice in one parallel group would be
                    // sent two links for the same document and the chain would
                    // wait on both, so it can never advance.
                    if (isset($seenFixedEmails[$key])) {
                        $validator->errors()->add(
                            "steps.$index.assigned_email",
                            trans('messages.signing.step_duplicate_recipient')
                        );
                    }

                    $seenFixedEmails[$key] = true;
                }
            }

            // A chain of nothing but cc recipients never waits for anyone and
            // completes the instant it starts, which is not what anyone
            // configuring a signing flow believes they are building.
            if ($steps !== [] && $this->boolean('signing_flow_enabled')) {
                $actionable = array_filter(
                    $steps,
                    fn ($step) => ($step['action'] ?? null) !== FormSigningStep::ACTION_CC
                );

                if ($actionable === []) {
                    $validator->errors()->add('steps', trans('messages.signing.step_needs_actionable'));
                } else {
                    // Every signer optional means a document whose fields
                    // were all left blank goes nowhere and nobody signs it.
                    // One step that always happens keeps the round meaningful.
                    $required = array_filter(
                        $actionable,
                        fn ($step) => ! (filter_var($step['is_optional'] ?? false, FILTER_VALIDATE_BOOLEAN)
                            && ($step['assignment_mode'] ?? null) === FormSigningStep::ASSIGNMENT_FROM_FIELD)
                    );

                    if ($required === []) {
                        $validator->errors()->add('steps', trans('messages.signing.step_needs_required'));
                    }
                }
            }
        });
    }

    /**
     * Email-capable field ids on this form, or null when the structure cannot
     * be read (in which case we do not block the save on a guess).
     *
     * @return array<int,string>|null
     */
    private function emailFieldIds(): ?array
    {
        $form = Form::find((int) $this->route('id'));

        if (! $form || ! is_array($form->properties)) {
            return null;
        }

        $ids = [];

        foreach ($form->properties as $block) {
            if (($block['type'] ?? null) === 'email' && filled($block['id'] ?? null)) {
                $ids[] = $block['id'];
            }
        }

        return $ids;
    }

    /**
     * Blocks whose answer could be dialled.
     *
     * Accepts `text` alongside `phone_number` because a great many Hebrew
     * forms in the wild ask for a mobile in a plain text field, and refusing
     * those would make the feature unusable on exactly the forms most likely
     * to want it. The number itself is still validated at send time, so a
     * loose field type cannot produce a bad send — only a fallback to email.
     *
     * @return array<int,string>|null null when the form cannot be inspected
     */
    private function phoneFieldIds(): ?array
    {
        $form = Form::find((int) $this->route('id'));

        if (! $form || ! is_array($form->properties)) {
            return null;
        }

        $ids = [];

        foreach ($form->properties as $block) {
            if (in_array($block['type'] ?? null, ['phone_number', 'text'], true)
                && filled($block['id'] ?? null)) {
                $ids[] = $block['id'];
            }
        }

        return $ids;
    }
}
