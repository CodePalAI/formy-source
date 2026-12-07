<?php

namespace App\Service\Payments;

use App\Models\Forms\Form;
use App\Service\Forms\FormLogicPropertyResolver;
use App\Service\Forms\FormPageReachability;
use App\Service\Forms\LogicHiddenAnswers;
use App\Service\Money\Money;
use App\Service\Money\MoneyValueException;
use Throwable;

/**
 * The amount a response owes, worked out on the server only.
 *
 * Read from the form's definition and the response as it counts: without the
 * answers the respondent's own path hid or skipped, and with the totals the
 * server computes itself (LogicHiddenAnswers). Nothing the browser says about
 * an amount, a price or a total is used.
 *
 * Keep in sync with `client/lib/forms/payments/resolvePaymentAmount.js`,
 * which mirrors this for display only.
 */
final class PaymentAmountResolver
{
    public const REASON_NO_BLOCK = 'no_block';

    public const REASON_HIDDEN = 'hidden';

    public const REASON_ZERO = 'zero';

    public const REASON_CONFIGURATION = 'invalid_configuration';

    public const REASON_UNRESOLVED = 'amount_unresolved';

    public const REASON_BELOW_MINIMUM = 'below_minimum';

    public const REASON_ABOVE_MAXIMUM = 'above_maximum';

    public function resolve(Form $form, array $answers): AmountResolution
    {
        $block = PaymentBlock::ofForm($form);
        if ($block === null) {
            return AmountResolution::nothing(self::REASON_NO_BLOCK);
        }

        $source = PaymentBlock::source($block);
        if ($source === null) {
            return AmountResolution::refused(self::REASON_CONFIGURATION);
        }

        ['excluded' => $excluded, 'computed' => $computed] = LogicHiddenAnswers::resolve($form, $answers);
        $kept = array_diff_key($answers, $excluded);

        if ($this->hiddenOnPath($form, $block, $kept, $computed)) {
            return AmountResolution::nothing(self::REASON_HIDDEN, $source);
        }

        [$amount, $inputs, $failure] = match ($source) {
            PaymentBlock::SOURCE_FIXED => $this->fixed($block),
            PaymentBlock::SOURCE_OPTION_PRICES => $this->optionPrices($form, $block, $kept),
            PaymentBlock::SOURCE_COMPUTED => $this->computed($block, $computed),
        };

        if ($failure !== null) {
            return AmountResolution::refused($failure, $source, $inputs);
        }

        if (Money::equals($amount, Money::zero())) {
            return AmountResolution::nothing(self::REASON_ZERO, $source, $inputs);
        }

        if (Money::lessThan($amount, PaymentBlock::minAmount())) {
            return AmountResolution::refused(self::REASON_BELOW_MINIMUM, $source, $inputs + ['amount' => $amount]);
        }

        if (Money::greaterThan($amount, PaymentBlock::maxAmount())) {
            return AmountResolution::refused(self::REASON_ABOVE_MAXIMUM, $source, $inputs + ['amount' => $amount]);
        }

        return AmountResolution::owed(Money::toMinor($amount), $source, $inputs);
    }

    /**
     * Is the block off the respondent's path: hidden by its own rule (as the
     * browser evaluated it), or on a page their route skipped?
     */
    private function hiddenOnPath(Form $form, array $block, array $kept, array $computed): bool
    {
        $values = array_replace($kept, $computed);

        try {
            if (in_array((string) $block['id'], FormPageReachability::unreachedPropertyIds($form, $values), true)) {
                return true;
            }

            return FormLogicPropertyResolver::isHidden(
                $block,
                array_replace(FormLogicPropertyResolver::withSelectOptionNames($form->properties ?? [], $kept), $computed),
            );
        } catch (Throwable) {
            // A rule that cannot be read hides nothing, as LogicHiddenAnswers
            // reads it: the respondent was shown the payment.
            return false;
        }
    }

    /** @return array{0: ?string, 1: array, 2: ?string} */
    private function fixed(array $block): array
    {
        $amount = PaymentBlock::configuredAmount($block['amount'] ?? null);

        return $amount === null
            ? [null, [], self::REASON_CONFIGURATION]
            : [$amount, ['amount' => $amount], null];
    }

    /**
     * The price of the chosen option, or the sum of the chosen options on a
     * multi-select. An option without a price costs nothing; an answer that
     * is no option at all (an "other" text) costs nothing either.
     *
     * @return array{0: ?string, 1: array, 2: ?string}
     */
    private function optionPrices(Form $form, array $block, array $kept): array
    {
        $fieldId = $block['amount_field_id'] ?? null;
        $field = $this->property($form, $fieldId);
        $type = $field['type'] ?? null;
        if ($field === null || !in_array($type, ['select', 'multi_select'], true)) {
            return [null, [], self::REASON_CONFIGURATION];
        }

        $prices = is_array($block['option_prices'] ?? null) ? $block['option_prices'] : [];
        $options = is_array($field[$type]['options'] ?? null) ? $field[$type]['options'] : [];
        $answer = $kept[$fieldId] ?? null;
        $chosen = is_array($answer) ? array_values($answer) : ($answer === null || $answer === '' ? [] : [$answer]);
        if ($type === 'select') {
            $chosen = array_slice($chosen, 0, 1);
        }

        $total = Money::zero();
        $selected = [];
        $seen = [];
        foreach ($chosen as $value) {
            if (!is_string($value) && !is_int($value)) {
                continue;
            }
            $option = $this->option($options, (string) $value);
            $optionId = $option === null ? null : (string) $option['id'];
            if ($optionId !== null && isset($seen[$optionId])) {
                continue;
            }

            $price = Money::zero();
            if ($optionId !== null && array_key_exists($optionId, $prices)
                && $prices[$optionId] !== null && $prices[$optionId] !== '') {
                $price = PaymentBlock::configuredAmount($prices[$optionId]);
                if ($price === null) {
                    return [null, ['field_id' => $fieldId], self::REASON_CONFIGURATION];
                }
            }

            if ($optionId !== null) {
                $seen[$optionId] = true;
            }
            $total = Money::add($total, $price);
            $selected[] = ['option_id' => $optionId, 'price' => $price];
        }

        return [$total, ['field_id' => $fieldId, 'selected' => $selected], null];
    }

    /** @return array{0: ?string, 1: array, 2: ?string} */
    private function computed(array $block, array $computed): array
    {
        $fieldId = $block['amount_field_id'] ?? null;
        if (!is_string($fieldId) || $fieldId === '') {
            return [null, [], self::REASON_CONFIGURATION];
        }

        $value = $computed[$fieldId] ?? null;
        if ($value === null || $value === '') {
            return [null, ['field_id' => $fieldId, 'value' => null], self::REASON_UNRESOLVED];
        }

        try {
            $amount = Money::parseNonNegative($value, 'amount');
        } catch (MoneyValueException) {
            return [null, ['field_id' => $fieldId], self::REASON_UNRESOLVED];
        }

        return [$amount, ['field_id' => $fieldId, 'value' => $amount], null];
    }

    private function property(Form $form, mixed $id): ?array
    {
        if (!is_string($id) || $id === '') {
            return null;
        }

        foreach ($form->properties ?? [] as $property) {
            if (is_array($property) && ($property['id'] ?? null) === $id) {
                return $property;
            }
        }

        return null;
    }

    /** The option an answer names, by id first (renaming keeps its price), then by name. */
    private function option(array $options, string $value): ?array
    {
        foreach ([fn ($o) => (string) $o['id'] === $value, fn ($o) => (string) ($o['name'] ?? '') === $value] as $matches) {
            foreach ($options as $option) {
                if (is_array($option) && isset($option['id']) && $matches($option)) {
                    return $option;
                }
            }
        }

        return null;
    }
}
