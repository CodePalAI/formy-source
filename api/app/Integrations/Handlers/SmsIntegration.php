<?php

namespace App\Integrations\Handlers;

use App\Exceptions\PlanLimitException;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Models\Integration\FormSmsNotificationRun;
use App\Open\MentionParser;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Forms\FormIntegrationGate;
use App\Service\Forms\FormLogicPropertyResolver;
use App\Service\Forms\FormSubmissionFormatter;
use App\Service\Integrations\Sms\SmsIntegrationSettings;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class SmsIntegration extends AbstractIntegrationHandler
{
    private ?FormSmsNotificationRun $notificationRun = null;
    private bool $replayed = false;
    private array $results = [];
    private array $outcome = ['status' => FormIntegrationsEvent::STATUS_UNKNOWN, 'data' => ['reason' => 'sms_outcome_unknown']];

    public static function getValidationRules(?Form $form): array
    {
        return SmsIntegrationSettings::rules($form);
    }

    public static function getValidationAttributes(): array
    {
        $attributes = [];
        foreach ((array) trans('sms.attributes') as $key => $label) {
            $attributes['data.' . $key] = $label;
        }
        $attributes['data.recipients.*'] = trans('sms.attributes.recipients');

        return $attributes;
    }

    protected function runsAfterCommit(): bool
    {
        return true;
    }

    public function handle(): void
    {
        $integration = $this->formIntegration->fresh();
        if ($integration === null || $integration->status !== FormIntegration::STATUS_ACTIVE
            || $integration->integration_id !== 'sms') {
            $this->skip('sms_inactive');

            return;
        }

        $this->formIntegration = $integration;
        $this->form = $integration->form()->with('workspace')->firstOrFail();
        $this->integrationData = $integration->data;
        $submissionId = $this->submissionData['submission_id'] ?? null;
        $submission = (is_int($submissionId) || (is_string($submissionId) && ctype_digit($submissionId)))
            ? $this->form->submissions()->where('status', FormSubmission::STATUS_COMPLETED)->find($submissionId)
            : null;
        if ($submission === null) {
            $this->skip('sms_submission_missing');

            return;
        }

        $this->claim($submission);
        if ($this->replayed) {
            return;
        }

        if (app(EnterpriseContracts::class)->excludesChannel($this->form->workspace, 'sms')) {
            $this->skip('sms_unavailable');

            return;
        }

        try {
            FormIntegrationGate::assert($this->form, 'sms');
        } catch (PlanLimitException) {
            $this->skip('sms_plan_required');

            return;
        }

        $settings = app(SmsIntegrationSettings::class);
        try {
            $settings->validate($this->form, (array) $this->integrationData);
        } catch (ValidationException) {
            $this->skip('sms_configuration_invalid');

            return;
        }
        if (! $settings->hasSavedPermission($integration)) {
            $this->skip('sms_permission_required');

            return;
        }
        if (! $this->shouldRun()) {
            $this->skip('conditions_not_met');

            return;
        }

        $body = $this->messageBody();
        if (! mb_check_encoding($body, 'UTF-8') || trim($body) === ''
            || mb_strlen($body, 'UTF-8') > SmsIntegrationSettings::MAX_MESSAGE_LENGTH) {
            $this->outcome = [
                'status' => FormIntegrationsEvent::STATUS_ERROR,
                'data' => ['reason' => 'sms_message_invalid'],
            ];

            return;
        }

        $phones = $this->integrationData->recipient_mode === 'fixed'
            ? SmsIntegrationSettings::fixedRecipients((array) $this->integrationData)
            : $this->respondentRecipients($submission);
        if ($phones === []) {
            return;
        }

        $dispatcher = MessageDispatcher::make();
        if (! $dispatcher->canDeliver(OutboundMessage::CHANNEL_SMS, (int) $this->form->workspace_id)) {
            $this->skip('sms_unavailable');

            return;
        }

        $consent = app(RecipientConsent::class);
        foreach ($phones as $phone) {
            $message = new OutboundMessage(
                to: $phone,
                channel: OutboundMessage::CHANNEL_SMS,
                body: $body,
                purpose: OutboundMessage::PURPOSE_FORM_NOTIFICATION,
                context: ['form_id' => $this->form->id, 'submission_id' => $submission->id],
            );
            $blocked = $consent->blockedReason($message, $this->form->workspace_id);
            if ($this->integrationData->recipient_mode === 'respondent'
                && in_array($blocked, [null, 'consent_missing'], true)) {
                $consent->grant(
                    $this->form->workspace_id,
                    $phone,
                    OutboundMessage::CHANNEL_SMS,
                    sprintf('sms-submission:form:%d:integration:%d:submission:%d', $this->form->id, $integration->id, $submission->id),
                );
                $blocked = $consent->blockedReason($message, $this->form->workspace_id);
            }

            $result = ['recipient_hash' => RecipientConsent::fingerprint($phone), 'recipient' => $phone->masked()];
            if ($blocked !== null) {
                $result += ['status' => 'skipped', 'reason' => self::reasonFor($blocked)];
            } else {
                $sent = $dispatcher->send($message, $this->form->workspace_id);
                $status = match (true) {
                    $sent->accepted => 'accepted',
                    $sent->status === 'unknown' => 'unknown',
                    $sent->status === 'unavailable' => 'skipped',
                    default => 'error',
                };
                $result += [
                    'status' => $status,
                    'reason' => $sent->accepted ? 'sms_accepted'
                        : ($status === 'unknown' ? 'sms_outcome_unknown' : self::reasonFor($sent->errorCode)),
                ];
                if ($sent->deliveryId !== null && Str::isUuid($sent->deliveryId)) {
                    $result['delivery_id'] = $sent->deliveryId;
                }
            }
            $this->results[] = $result;
            // Persist progress before the next recipient. A killed worker
            // leaves an honest unknown outcome and a claim that cannot replay.
            $this->recordEvent([
                'status' => FormIntegrationsEvent::STATUS_UNKNOWN,
                'data' => ['reason' => 'sms_outcome_unknown', 'recipients' => $this->results],
            ]);
        }

        $this->outcome = $this->summarizeResults();
    }

    private function claim(FormSubmission $submission): void
    {
        $this->notificationRun = DB::transaction(function () use ($submission): FormSmsNotificationRun {
            $run = FormSmsNotificationRun::firstOrCreate([
                'form_integration_id' => $this->formIntegration->id,
                'form_submission_id' => $submission->id,
            ], [
                'workspace_id' => $this->form->workspace_id,
                ...$this->outcome,
            ]);
            $this->replayed = ! $run->wasRecentlyCreated;
            if (! $this->replayed) {
                $event = $this->formIntegration->events()->create($this->outcome);
                $run->update(['event_id' => $event->id]);
            }

            return $run;
        });
    }

    /** @return list<PhoneNumber> */
    private function respondentRecipients(FormSubmission $submission): array
    {
        $consentId = $this->integrationData->consent_field_id;
        $field = collect($this->form->properties)->firstWhere('id', $consentId);
        $stored = $submission->data ?? [];
        if (! SmsIntegrationSettings::isAffirmative($this->submissionData[$consentId] ?? null)
            || ! SmsIntegrationSettings::isAffirmative($stored[$consentId] ?? null)
            || FormLogicPropertyResolver::isHidden($field, $this->submissionData, $this->form)
            || FormLogicPropertyResolver::isDisabled($field, $this->submissionData, $this->form)
            || FormLogicPropertyResolver::isHidden($field, $stored, $this->form)
            || FormLogicPropertyResolver::isDisabled($field, $stored, $this->form)) {
            $this->skip('sms_consent_missing');

            return [];
        }

        $fieldId = $this->integrationData->phone_field_id;
        $raw = $this->submissionData[$fieldId] ?? null;
        $storedRaw = $stored[$fieldId] ?? null;
        $phone = is_string($raw) ? PhoneNumber::parse($raw) : null;
        $storedPhone = is_string($storedRaw) ? PhoneNumber::parse($storedRaw) : null;
        if ($phone === null || ! $phone->smsCapable || $storedPhone?->e164 !== $phone->e164) {
            $this->skip('sms_invalid_phone');

            return [];
        }

        return [$phone];
    }

    private function messageBody(): string
    {
        $messageForm = clone $this->form;
        $messageForm->properties = collect($this->form->properties)->filter(
            fn (array $field) => in_array($field['type'] ?? null, SmsIntegrationSettings::MESSAGE_FIELD_TYPES, true)
                && empty($field['hidden']) && empty($field['secret']) && empty($field['file_upload'])
        )->values()->all();
        $fields = (new FormSubmissionFormatter($messageForm, $this->submissionData))
            ->outputStringsOnly()->getFieldsWithValue();

        return (new MentionParser($this->integrationData->message, $fields))->parseAsText();
    }

    private static function reasonFor(?string $code): string
    {
        return match ($code) {
            'quota_exceeded' => 'sms_quota_exceeded',
            'rate_limited' => 'sms_rate_limited',
            'consent_missing' => 'sms_consent_missing',
            'recipient_opted_out' => 'sms_opted_out',
            'workspace_not_in_pilot', 'channel_unavailable' => 'sms_unavailable',
            'phone_not_sms_capable' => 'sms_invalid_phone',
            default => 'sms_provider_failed',
        };
    }

    private function summarizeResults(): array
    {
        $counts = array_count_values(array_column($this->results, 'status'));
        $status = match (true) {
            isset($counts['unknown']) => FormIntegrationsEvent::STATUS_UNKNOWN,
            isset($counts['error']) => FormIntegrationsEvent::STATUS_ERROR,
            isset($counts['skipped']) => FormIntegrationsEvent::STATUS_SKIPPED,
            default => FormIntegrationsEvent::STATUS_ACCEPTED,
        };
        $reason = count($counts) > 1 ? 'sms_partial' : ($this->results[0]['reason'] ?? 'sms_outcome_unknown');

        return [
            'status' => $status,
            'data' => [
                'reason' => $reason,
                'accepted_count' => $counts['accepted'] ?? 0,
                'recipient_count' => count($this->results),
                'recipients' => $this->results,
            ],
        ];
    }

    protected function successEvent(): array
    {
        return $this->skipReason === null ? $this->outcome : parent::successEvent();
    }

    protected function recordEvent(array $event): void
    {
        if ($this->replayed) {
            return;
        }
        if ($this->notificationRun === null) {
            parent::recordEvent($event);

            return;
        }

        DB::transaction(function () use ($event): void {
            $this->notificationRun->update($event);
            $storedEvent = FormIntegrationsEvent::find($this->notificationRun->event_id);
            if ($storedEvent === null) {
                $storedEvent = $this->formIntegration->events()->create($event);
                $this->notificationRun->update(['event_id' => $storedEvent->id]);
            } else {
                $storedEvent->update($event);
            }
        });
    }

    protected function failureEvent(\Exception $exception): array
    {
        return [
            'status' => $this->notificationRun ? FormIntegrationsEvent::STATUS_UNKNOWN : FormIntegrationsEvent::STATUS_ERROR,
            'data' => ['reason' => 'sms_outcome_unknown', 'recipients' => $this->results],
        ];
    }

    public function extractEventDataFromException(\Exception $e): array
    {
        return ['reason' => 'sms_outcome_unknown'];
    }

    protected function extractDiagnosticDataFromException(\Exception $e): array
    {
        return ['reason' => 'sms_integration_exception'];
    }
}
