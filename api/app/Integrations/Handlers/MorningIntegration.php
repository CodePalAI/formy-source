<?php

namespace App\Integrations\Handlers;

use App\Models\Forms\Form;
use App\Service\Morning\Config\MorningIntegrationSettings;
use App\Service\Morning\MorningAvailability;
use LogicException;

/**
 * Morning (חשבונית ירוקה) form-integration configuration.
 *
 * This class exists for *configuration* only — validation rules and the
 * registry contract. It deliberately refuses to execute.
 *
 * Every other integration is a notification: worst case a duplicate delivery
 * annoys someone. Morning issues fiscal documents that cannot be edited or
 * deleted once created, and the provider documents no request idempotency
 * key. AbstractIntegrationHandler::run() has no submission-level idempotency
 * and NotifyFormSubmission re-runs every integration from scratch on retry —
 * a contract its own test suite documents as a duplicate-delivery risk
 * (tests/Feature/Forms/NotifyFormSubmissionRetryTest.php). Inheriting that
 * behaviour would mean double-invoicing a real customer.
 *
 * Execution therefore lives in the dedicated, idempotent Morning runner keyed
 * on (form_integration, submission). Two independent guards keep this class
 * out of the generic path: the registry marks it `dedicated_runner`, which
 * NotifyFormSubmission skips, and handle() throws if anything ever reaches it
 * anyway.
 */
class MorningIntegration extends AbstractIntegrationHandler
{
    public static function getValidationRules(?Form $form): array
    {
        return MorningIntegrationSettings::validationRules($form);
    }

    /**
     * Normalize what gets persisted so the saved shape is stable regardless
     * of what the editor posted. A stable shape is what makes the preview
     * fingerprint and the canonical request hash meaningful.
     *
     * Note this receives the whole integration envelope (status, logic,
     * integration_id, data), not just `data`.
     */
    public static function formatData(array $data): array
    {
        $settings = MorningIntegrationSettings::fromArray($data['data'] ?? []);

        $mapping = static fn ($m) => $m?->toArray();

        $enrichment = [];
        foreach ($settings->clientEnrichment as $key => $value) {
            $enrichment[$key] = $value->toArray();
        }

        $data['data'] = array_filter([
            'connection_id' => $settings->connectionId,
            'document_type' => $settings->documentType,
            'language' => $settings->language,
            'currency' => $settings->currency,
            'currency_source' => $settings->currencySource,
            'currency_field_id' => $settings->currencyFieldId,
            'rate_strategy' => $settings->rateStrategy,
            'rate_value' => $settings->rateValue,
            'rate_field_id' => $settings->rateFieldId,
            'vat_type' => $settings->vatType,
            'price_includes_vat' => $settings->priceIncludesVat,
            'client' => array_filter([
                'email' => $mapping($settings->clientEmail),
                'name' => $mapping($settings->clientName),
                'enrichment' => $enrichment,
            ], static fn ($v) => $v !== null && $v !== []),
            'income' => array_filter([
                'description' => $mapping($settings->description),
                'quantity' => $mapping($settings->quantity),
                'unit_price' => $mapping($settings->unitPrice),
            ], static fn ($v) => $v !== null),
            'remarks' => $settings->remarks,
            'send_email' => $settings->sendEmail,
        ], static fn ($v) => $v !== null);

        return $data;
    }

    /**
     * Never run through the generic integration runner.
     *
     * @throws LogicException always
     */
    public function handle(): void
    {
        throw new LogicException(trans('messages.morning.generic_runner_forbidden'));
    }

    /**
     * Defence in depth: even if the registry flag were dropped, a Morning row
     * that somehow reached the generic runner must not be treated as
     * runnable.
     */
    protected function shouldRun(): bool
    {
        return false;
    }

    public static function integrationId(): string
    {
        return MorningAvailability::INTEGRATION_ID;
    }
}
