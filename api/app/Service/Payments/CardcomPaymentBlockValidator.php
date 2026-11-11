<?php

namespace App\Service\Payments;

use App\Exceptions\PlanLimitException;
use App\Models\Payments\PaymentConnection;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Money\Money;
use App\Service\Plans\PlanPolicy;

/**
 * Validates a provider (Cardcom) payment block as the editor saves it.
 *
 * Availability and the connection are checked when the block is added or
 * pointed at another connection, never on an unrelated save: an owner whose
 * terminal broke, or whose plan lapsed, must still be able to fix the rest
 * of the form. The form then refuses new responses on its own
 * (FormPaymentState), and the owner sees why.
 *
 * Form-level conflicts (signing rounds, editable responses, record matching,
 * a second document issuer) are PaymentFormConflicts' business.
 */
final class CardcomPaymentBlockValidator
{
    /**
     * @param  array  $context  `properties` (the incoming form), `workspace`,
     *                          `stored_properties` (the form as saved, if any), `user`
     * @return array<string, string> attribute => message
     *
     * @throws PlanLimitException when a block is added on a plan without payments
     */
    public function validate(array $block, array $context): array
    {
        $properties = is_array($context['properties'] ?? null) ? $context['properties'] : [];
        $workspace = $context['workspace'] ?? null;
        $user = $context['user'] ?? null;
        $stored = PaymentBlock::find($context['stored_properties'] ?? []);

        if (($block['provider'] ?? null) !== PaymentBlock::PROVIDER_CARDCOM || !$workspace instanceof Workspace) {
            return ['type' => trans('validation.payment.unsupported')];
        }

        $paymentBlocks = array_filter($properties, fn ($p) => is_array($p) && ($p['type'] ?? null) === PaymentBlock::TYPE);
        if (count($paymentBlocks) > 1) {
            return ['type' => trans('validation.payment.cardcom.one_block')];
        }

        $connectionId = PaymentBlock::connectionId($block);
        $isNew = $stored === null;
        $connectionChanged = $isNew || PaymentBlock::connectionId($stored) !== $connectionId;

        if ($isNew) {
            $state = PaymentsAvailability::stateFor($workspace);
            if ($state === PaymentsAvailability::STATE_PLAN_REQUIRED) {
                throw new PlanLimitException(
                    limitCode: PaymentsAvailability::LIMIT_CODE,
                    feature: PaymentsAvailability::LIMIT_CODE,
                    targetPlan: PlanPolicy::minimumTierForFeature(PlanPolicy::FORM_PAYMENTS_FEATURE),
                    context: ['provider' => PaymentsAvailability::PROVIDER],
                );
            }
            if ($state !== PaymentsAvailability::STATE_AVAILABLE) {
                return ['type' => trans('validation.payment.cardcom.unavailable')];
            }
        }

        $errors = [];

        if ($connectionChanged) {
            if ($connectionId === null) {
                $errors['connection_id'] = trans('validation.payment.cardcom.connection_required');
            } elseif (($message = $this->connectionError($workspace, $connectionId, $user instanceof User ? $user : null)) !== null) {
                $errors['connection_id'] = $message;
            }
        }

        $errors += $this->amountErrors($block, $properties);

        $max = (int) config('payments.cardcom.max_installments', 12);
        $installments = filter_var($block['max_installments'] ?? null, FILTER_VALIDATE_INT);
        if ($installments === false || $installments < 1 || $installments > $max) {
            $errors['max_installments'] = trans('validation.payment.cardcom.max_installments', ['max' => $max]);
        }

        $productName = $block['product_name'] ?? null;
        if ($productName !== null && (!is_string($productName) || mb_strlen(trim($productName)) > PaymentBlock::PRODUCT_NAME_MAX)) {
            $errors['product_name'] = trans('validation.payment.cardcom.product_name', ['max' => PaymentBlock::PRODUCT_NAME_MAX]);
        }

        return $errors + $this->documentErrors($block, $properties) + $this->prefillErrors($block, $properties);
    }

    private function connectionError(Workspace $workspace, string $connectionId, ?User $user): ?string
    {
        $connection = PaymentConnection::query()
            ->where('workspace_id', $workspace->id)
            ->where('public_id', $connectionId)
            ->first();

        if ($connection === null || !$connection->acceptsNewPayments()) {
            return trans('validation.payment.cardcom.connection_invalid');
        }

        if ($connection->isTestEnvironment() && !PaymentsAvailability::canUseTestTerminal($user)) {
            return trans('validation.payment.cardcom.connection_test_staff_only');
        }

        return null;
    }

    /** @return array<string, string> */
    private function amountErrors(array $block, array $properties): array
    {
        $bounds = [
            'min' => Money::formatIls(Money::toMinor(PaymentBlock::minAmount())),
            'max' => Money::formatIls(Money::toMinor(PaymentBlock::maxAmount())),
        ];

        switch (PaymentBlock::source($block)) {
            case PaymentBlock::SOURCE_FIXED:
                $amount = PaymentBlock::configuredAmount($block['amount'] ?? null);

                return $amount !== null && PaymentBlock::withinBounds($amount)
                    ? []
                    : ['amount' => trans('validation.payment.cardcom.amount', $bounds)];

            case PaymentBlock::SOURCE_OPTION_PRICES:
                $field = $this->field($properties, $block['amount_field_id'] ?? null);
                $type = $field['type'] ?? null;
                if (!in_array($type, ['select', 'multi_select'], true)) {
                    return ['amount_field_id' => trans('validation.payment.cardcom.amount_field_select')];
                }

                return $this->optionPriceErrors($block, $field[$type]['options'] ?? [], $bounds);

            case PaymentBlock::SOURCE_COMPUTED:
                if (($this->field($properties, $block['amount_field_id'] ?? null)['type'] ?? null) !== 'computed') {
                    return ['amount_field_id' => trans('validation.payment.cardcom.amount_field_computed')];
                }
                if (!(bool) config('formy.computed_fields', false)) {
                    return ['amount_field_id' => trans('validation.payment.cardcom.computed_unavailable')];
                }

                return [];

            default:
                return ['amount_source' => trans('validation.payment.cardcom.amount_source')];
        }
    }

    /** @return array<string, string> */
    private function optionPriceErrors(array $block, mixed $options, array $bounds): array
    {
        $prices = $block['option_prices'] ?? null;
        if (!is_array($prices)) {
            return ['option_prices' => trans('validation.payment.cardcom.option_prices_empty')];
        }

        $priced = 0;
        foreach (is_array($options) ? $options : [] as $option) {
            if (!is_array($option) || !isset($option['id'])) {
                continue;
            }
            $price = $prices[(string) $option['id']] ?? null;
            if ($price === null || $price === '') {
                continue;
            }
            $amount = PaymentBlock::configuredAmount($price);
            if ($amount === null || !PaymentBlock::withinBounds($amount)) {
                return ['option_prices' => trans('validation.payment.cardcom.option_price', $bounds + [
                    'option' => (string) ($option['name'] ?? $option['id']),
                ])];
            }
            $priced++;
        }

        return $priced > 0 ? [] : ['option_prices' => trans('validation.payment.cardcom.option_prices_empty')];
    }

    /** @return array<string, string> */
    private function documentErrors(array $block, array $properties): array
    {
        $document = $block['document'] ?? null;
        $mode = is_array($document) ? ($document['mode'] ?? null) : null;
        if (!in_array($mode, PaymentBlock::DOCUMENT_MODES, true)) {
            return ['document.mode' => trans('validation.payment.cardcom.document_mode')];
        }

        if ($mode !== PaymentBlock::DOCUMENT_PROVIDER) {
            return [];
        }

        $errors = [];
        $nameField = PaymentBlock::fieldRef($block, 'document', 'name_field_id');
        if ($nameField === null) {
            $errors['document.name_field_id'] = trans('validation.payment.cardcom.document_name_field');
        } elseif (!$this->isAnswerField($this->field($properties, $nameField))) {
            $errors['document.name_field_id'] = trans('validation.payment.cardcom.field_missing');
        }

        $emailField = PaymentBlock::fieldRef($block, 'document', 'email_field_id');
        if ($emailField !== null && ($this->field($properties, $emailField)['type'] ?? null) !== 'email') {
            $errors['document.email_field_id'] = trans('validation.payment.cardcom.email_field');
        }

        $taxIdField = PaymentBlock::fieldRef($block, 'document', 'tax_id_field_id');
        if ($taxIdField !== null && !$this->isAnswerField($this->field($properties, $taxIdField))) {
            $errors['document.tax_id_field_id'] = trans('validation.payment.cardcom.field_missing');
        }

        return $errors;
    }

    /** @return array<string, string> */
    private function prefillErrors(array $block, array $properties): array
    {
        $errors = [];
        foreach (PaymentBlock::PREFILL_FIELD_KEYS as $key) {
            $fieldId = PaymentBlock::fieldRef($block, 'prefill', $key);
            if ($fieldId !== null && !$this->isAnswerField($this->field($properties, $fieldId))) {
                $errors["prefill.{$key}"] = trans('validation.payment.cardcom.field_missing');
            }
        }

        if (($fieldId = PaymentBlock::fieldRef($block, 'prefill', 'email_field_id')) !== null && !isset($errors['prefill.email_field_id'])
            && ($this->field($properties, $fieldId)['type'] ?? null) !== 'email') {
            $errors['prefill.email_field_id'] = trans('validation.payment.cardcom.email_field');
        }

        return $errors;
    }

    private function field(array $properties, mixed $id): ?array
    {
        if (!is_string($id) || $id === '') {
            return null;
        }

        foreach ($properties as $property) {
            if (is_array($property) && ($property['id'] ?? null) === $id) {
                return $property;
            }
        }

        return null;
    }

    /** A question the respondent answers, so its answer can be copied somewhere. */
    private function isAnswerField(?array $field): bool
    {
        $type = (string) ($field['type'] ?? '');

        return $type !== '' && !str_starts_with($type, 'nf-')
            && !in_array($type, [PaymentBlock::TYPE, 'signature', 'files', 'matrix', 'repeater'], true);
    }
}
