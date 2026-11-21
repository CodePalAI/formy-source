<?php

namespace App\Service\Integrations\Sms;

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\User;
use App\Open\MentionParser;
use App\Service\Forms\FormIntegrationGate;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class SmsIntegrationSettings
{
    private static ?array $approvedConsentLabels = null;

    public const MAX_RECIPIENTS = 10;
    public const MAX_MESSAGE_LENGTH = 1000;
    public const MESSAGE_FIELD_TYPES = [
        'text', 'number', 'email', 'phone_number', 'date', 'select', 'multi_select',
        'checkbox', 'url', 'rating', 'scale', 'slider', 'generated_id',
    ];

    public static function rules(?Form $form, bool $requireAttestation = true): array
    {
        $fields = collect($form?->properties ?? []);
        $rules = [
            'recipient_mode' => ['required', 'string', Rule::in(['fixed', 'respondent'])],
            'recipients' => ['exclude_unless:data.recipient_mode,fixed', 'required', 'array', 'min:1', 'max:' . self::MAX_RECIPIENTS],
            'recipients.*' => ['bail', 'required', 'string', 'max:80', function ($attribute, $value, $fail): void {
                if (! PhoneNumber::isValidForChannel($value, OutboundMessage::CHANNEL_SMS)) {
                    $fail(trans('sms.validation.mobile_number'));
                }
            }],
            'phone_field_id' => [
                'exclude_unless:data.recipient_mode,respondent', 'required', 'string',
                Rule::in($fields->where('type', 'phone_number')->pluck('id')->all()),
            ],
            'consent_field_id' => [
                'exclude_unless:data.recipient_mode,respondent', 'required', 'string',
                function ($attribute, $value, $fail) use ($fields): void {
                    $field = $fields->firstWhere('id', $value);
                    if (! is_array($field) || ! self::isConsentField($field)) {
                        $fail(trans('sms.validation.consent_field'));
                    }
                },
            ],
            'message' => ['bail', 'required', 'string', 'max:12000', function ($attribute, $value, $fail): void {
                if (! mb_check_encoding($value, 'UTF-8')
                    || mb_strlen((new MentionParser($value, []))->parseAsText(), 'UTF-8') > self::MAX_MESSAGE_LENGTH) {
                    $fail(trans('sms.validation.message_length'));
                }
            }],
            'from' => ['prohibited'],
            'sender' => ['prohibited'],
        ];
        if ($requireAttestation) {
            $rules['fixed_consent_confirmed'] = ['exclude_unless:data.recipient_mode,fixed', 'required', 'accepted'];
        }

        return $rules;
    }

    public static function isConsentField(array $field): bool
    {
        if (($field['type'] ?? null) !== 'checkbox'
            || ! empty($field['hidden'])
            || ! empty($field['hide_field_name'])
            || ! empty($field['disabled'])
            || ($field['pdf_display_mode'] ?? null) === 'pdf_only'
            || ! in_array($field['prefill'] ?? null, [null, false, 0, '0', '', 'false'], true)) {
            return false;
        }

        self::$approvedConsentLabels ??= array_map(
            self::normalizeConsentLabel(...),
            json_decode(file_get_contents(resource_path('data/forms/sms-consent-labels.json')), true, flags: JSON_THROW_ON_ERROR),
        );

        return in_array(self::normalizeConsentLabel((string) ($field['name'] ?? '')), self::$approvedConsentLabels, true);
    }

    private static function normalizeConsentLabel(string $label): string
    {
        $label = trim((string) preg_replace('/\s+/u', ' ', strip_tags($label)));

        return mb_strtolower((string) preg_replace('/\.$/', '', $label), 'UTF-8');
    }

    public static function isAffirmative(mixed $value): bool
    {
        return in_array($value, [true, 1, '1'], true);
    }

    /** @return list<PhoneNumber> */
    public static function fixedRecipients(array $data): array
    {
        $recipients = [];
        foreach ((array) ($data['recipients'] ?? []) as $value) {
            $phone = is_string($value) ? PhoneNumber::parse($value) : null;
            if ($phone === null || ! $phone->smsCapable) {
                throw ValidationException::withMessages(['data.recipients' => trans('sms.validation.mobile_number')]);
            }
            $recipients[$phone->e164] = $phone;
        }

        return array_values($recipients);
    }

    public static function publicData(array $data): array
    {
        $settings = Arr::only($data, ['recipient_mode', 'message']);
        if (($data['recipient_mode'] ?? null) === 'fixed') {
            $settings['recipients'] = array_map(fn (PhoneNumber $phone) => $phone->e164, self::fixedRecipients($data));
        } else {
            $settings += Arr::only($data, ['phone_field_id', 'consent_field_id']);
        }

        return $settings;
    }

    /**
     * This is the only integration path that grants fixed-recipient consent.
     * Neither model events, copies, status toggles nor submissions call it.
     */
    public function save(Form $form, array $attributes, User $actor, ?FormIntegration $existing = null): FormIntegration
    {
        return app(\App\Service\Forms\FormDefinitionOperations::class)->withLiveForm($actor, $form, function (Form $form) use ($attributes, $actor, $existing): FormIntegration {
            Gate::forUser($actor)->authorize('manageIntegrations', $form);
            FormIntegrationGate::assert($form, 'sms');
            $this->validate($form, $attributes['data'] ?? [], true);
            $data = self::publicData($attributes['data']);

            $integration = $existing
                ? $form->integrations()->lockForUpdate()->findOrFail($existing->id)
                : new FormIntegration(['form_id' => $form->id]);
            $integration->fill([
                'integration_id' => 'sms',
                'status' => $attributes['status'],
                'logic' => $attributes['logic'] ?? [],
                'oauth_id' => null,
                'data' => $data,
            ]);
            $integration->save();
            $integration->setRelation('form', $form);

            $source = sprintf('sms-integration:%s:form:%d:integration:%d:actor:%d', $data['recipient_mode'], $form->id, $integration->id, $actor->id);
            $data['permission'] = [
                'source' => $source,
                'recorded_at' => now()->toIso8601String(),
                'configuration_hash' => $this->configurationHash($integration),
            ];
            $integration->update(['data' => $data]);

            if ($data['recipient_mode'] === 'fixed') {
                foreach (self::fixedRecipients($data) as $phone) {
                    app(RecipientConsent::class)->grant($form->workspace_id, $phone, OutboundMessage::CHANNEL_SMS, $source);
                }
            }

            return $integration;
        }, 'manageIntegrations');
    }

    public function assertCanActivate(FormIntegration $integration): void
    {
        FormIntegrationGate::assert($integration->form, 'sms');
        $this->validate($integration->form, (array) $integration->data, false);
        if (! $this->hasSavedPermission($integration)) {
            throw ValidationException::withMessages(['data.fixed_consent_confirmed' => trans('sms.validation.configure_permission')]);
        }
    }

    public function hasSavedPermission(FormIntegration $integration): bool
    {
        $recordedHash = data_get($integration->data, 'permission.configuration_hash');

        return is_string($recordedHash) && hash_equals($recordedHash, $this->configurationHash($integration));
    }

    public function validate(Form $form, array $data, bool $requireAttestation = false): void
    {
        $rules = [];
        foreach (self::rules($form, $requireAttestation) as $key => $rule) {
            $rules['data.' . $key] = $rule;
        }
        Validator::make(['data' => $data], $rules)->validate();
    }

    private function configurationHash(FormIntegration $integration): string
    {
        $data = (array) $integration->data;
        $recipients = ($data['recipient_mode'] ?? null) === 'fixed'
            ? array_map(fn (PhoneNumber $phone) => RecipientConsent::fingerprint($phone), self::fixedRecipients($data))
            : [];
        sort($recipients);

        return hash('sha256', json_encode([
            $integration->form->workspace_id, $integration->form_id, $integration->id,
            $data['recipient_mode'] ?? null, $recipients,
            $data['phone_field_id'] ?? null, $data['consent_field_id'] ?? null,
        ], JSON_THROW_ON_ERROR));
    }
}
