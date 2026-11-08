<?php

namespace App\Service\Morning;

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningConnection;
use App\Service\Morning\Config\MorningIntegrationSettings;
use App\Service\Payments\PaymentFormConflicts;

/**
 * Decides whether a saved Morning configuration is allowed to become active.
 *
 * Everything here is local: it never talks to the provider. A fresh, passing
 * provider preview is required *in addition* to this (see MorningPreviewService),
 * because only the provider can tell us the document it would actually build.
 * The split matters — an admin can keep editing a draft while it is incomplete,
 * and only the activation step pays for a network round trip.
 */
class MorningConfigurationValidator
{
    /**
     * @return list<array{code: string, field: string|null, severity: string}>
     */
    public function problems(
        Form $form,
        MorningIntegrationSettings $settings,
        ?MorningConnection $connection,
    ): array {
        $problems = [];

        $add = static function (string $code, ?string $field = null, string $severity = 'error') use (&$problems): void {
            $problems[] = ['code' => $code, 'field' => $field, 'severity' => $severity];
        };

        if ($connection === null) {
            $add('connection_missing', 'connection_id');
        } else {
            if ($connection->workspace_id !== $form->workspace_id) {
                $add('connection_foreign', 'connection_id');
            }

            if (!$connection->isUsable()) {
                $add('connection_' . $connection->status, 'connection_id');
            }
        }

        if (!in_array($settings->documentType, (array) config('morning.allowed_document_types', []), true)) {
            $add('document_type_unsupported', 'document_type');
        }

        // One payment, one tax document: where Cardcom already issues the
        // document for the form's payment, Morning may not add a tax invoice.
        if (app(PaymentFormConflicts::class)->morningDocumentConflicts($form, $settings->documentType)) {
            $add('payment_document_conflict', 'document_type');
        }

        if (!in_array($settings->vatType, (array) config('morning.allowed_vat_types', []), true)) {
            $add('vat_type_unsupported', 'vat_type');
        }

        if ($settings->clientEmail === null) {
            $add('client_email_missing', 'client.email');
        }

        if ($settings->description === null) {
            $add('description_missing', 'income.description');
        }

        if ($settings->unitPrice === null) {
            $add('unit_price_missing', 'income.unit_price');
        }

        $problems = array_merge($problems, $this->currencyProblems($settings));

        foreach ($settings->missingFieldIds($form) as $fieldId) {
            // A mapping pointing at a deleted field is not a warning: the
            // integration would issue a document with a blank or wrong value.
            $problems[] = ['code' => 'field_missing', 'field' => $fieldId, 'severity' => 'error'];
        }

        foreach ($this->typeMismatches($form, $settings) as $mismatch) {
            $problems[] = $mismatch;
        }

        if ($settings->sendEmail) {
            $add('email_delivery_enabled', 'send_email', 'warning');
        }

        if ($connection?->isProduction()) {
            $add('production_connection', 'connection_id', 'warning');
        }

        return $problems;
    }

    /**
     * @return list<array{code: string, field: string|null, severity: string}>
     */
    private function currencyProblems(MorningIntegrationSettings $settings): array
    {
        $problems = [];

        if ($settings->currencySource === MorningIntegrationSettings::CURRENCY_SOURCE_FIELD) {
            if ($settings->currencyFieldId === null) {
                $problems[] = ['code' => 'currency_field_missing', 'field' => 'currency_field_id', 'severity' => 'error'];
            }

            // A submission-driven currency can turn any document into a
            // foreign-currency one, so the rate strategy must cover that case
            // even if today's submissions all happen to be in shekels.
            if ($settings->rateStrategy === MorningIntegrationSettings::RATE_STRATEGY_PROVIDER) {
                $problems[] = ['code' => 'rate_strategy_provider_with_mapped_currency', 'field' => 'rate_strategy', 'severity' => 'warning'];
            }
        } elseif ($settings->currency === null || !preg_match('/^[A-Z]{3}$/', $settings->currency)) {
            $problems[] = ['code' => 'currency_missing', 'field' => 'currency', 'severity' => 'error'];
        }

        $needsRate = $settings->currencySource === MorningIntegrationSettings::CURRENCY_SOURCE_FIELD
            || $settings->requiresExchangeRate($settings->currency);

        if (!$needsRate) {
            return $problems;
        }

        if ($settings->rateStrategy === MorningIntegrationSettings::RATE_STRATEGY_FIXED) {
            try {
                $rate = MorningMoney::parsePositive((string) $settings->rateValue, 'rate_value', MorningMoney::RATE_SCALE);

                if (
                    MorningMoney::lessThan($rate, (string) config('morning.exchange_rate.min', '0.000001'))
                    || MorningMoney::greaterThan($rate, (string) config('morning.exchange_rate.max', '1000000'))
                ) {
                    $problems[] = ['code' => 'rate_out_of_range', 'field' => 'rate_value', 'severity' => 'error'];
                }
            } catch (MorningValueException) {
                $problems[] = ['code' => 'rate_invalid', 'field' => 'rate_value', 'severity' => 'error'];
            }

            // A rate frozen in configuration silently drifts from reality.
            $problems[] = ['code' => 'fixed_rate_drifts', 'field' => 'rate_value', 'severity' => 'warning'];
        }

        if ($settings->rateStrategy === MorningIntegrationSettings::RATE_STRATEGY_FIELD && $settings->rateFieldId === null) {
            $problems[] = ['code' => 'rate_field_missing', 'field' => 'rate_field_id', 'severity' => 'error'];
        }

        return $problems;
    }

    /**
     * Mapped fields whose type cannot produce a usable value.
     *
     * @return list<array{code: string, field: string|null, severity: string}>
     */
    private function typeMismatches(Form $form, MorningIntegrationSettings $settings): array
    {
        $types = collect($form->properties ?? [])
            ->filter(fn ($p) => isset($p['id']))
            ->mapWithKeys(fn ($p) => [(string) $p['id'] => (string) ($p['type'] ?? '')])
            ->all();

        $numericFriendly = ['number', 'rating', 'scale', 'slider', 'text'];
        $multiValue = ['files', 'multi_select', 'matrix'];

        $problems = [];

        $check = static function (?string $fieldId, array $allowed, string $code) use ($types, &$problems): void {
            if ($fieldId === null || !isset($types[$fieldId])) {
                return;
            }

            if (!in_array($types[$fieldId], $allowed, true)) {
                $problems[] = ['code' => $code, 'field' => $fieldId, 'severity' => 'error'];
            }
        };

        $check($settings->quantity?->isField() ? $settings->quantity->fieldId : null, $numericFriendly, 'field_not_numeric');
        $check($settings->unitPrice?->isField() ? $settings->unitPrice->fieldId : null, $numericFriendly, 'field_not_numeric');
        $check($settings->rateStrategy === MorningIntegrationSettings::RATE_STRATEGY_FIELD ? $settings->rateFieldId : null, $numericFriendly, 'field_not_numeric');

        foreach ($settings->referencedFieldIds() as $fieldId) {
            if (in_array($types[$fieldId] ?? '', $multiValue, true)) {
                $problems[] = ['code' => 'field_multi_value', 'field' => $fieldId, 'severity' => 'error'];
            }
        }

        return $problems;
    }

    /**
     * @param list<array{code: string, field: string|null, severity: string}> $problems
     */
    public function hasBlockingProblem(array $problems): bool
    {
        foreach ($problems as $problem) {
            if (($problem['severity'] ?? 'error') === 'error') {
                return true;
            }
        }

        return false;
    }

    /**
     * A fingerprint of everything an approved preview was based on. When any
     * of it changes the stored preview no longer proves anything, so
     * activation must be re-earned.
     */
    public function previewFingerprint(
        Form $form,
        MorningIntegrationSettings $settings,
        ?MorningConnection $connection,
    ): string {
        $fields = collect($form->properties ?? [])
            ->filter(fn ($p) => in_array((string) ($p['id'] ?? ''), $settings->referencedFieldIds(), true))
            ->map(fn ($p) => ['id' => (string) $p['id'], 'type' => (string) ($p['type'] ?? '')])
            ->sortBy('id')
            ->values()
            ->all();

        return hash('sha256', json_encode([
            'settings' => $settings,
            'fields' => $fields,
            'connection' => $connection?->id,
            'environment' => $connection?->environment,
            'credential_version' => $connection?->credential_version,
        ], JSON_UNESCAPED_UNICODE));
    }

    public function settingsFor(FormIntegration $integration): MorningIntegrationSettings
    {
        return MorningIntegrationSettings::fromArray($integration->data);
    }
}
