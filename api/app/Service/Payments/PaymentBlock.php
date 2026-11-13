<?php

namespace App\Service\Payments;

use App\Models\Forms\Form;
use App\Models\Payments\FormPayment;
use App\Service\Money\Money;
use App\Service\Money\MoneyValueException;

/**
 * The payment block as a form stores it.
 *
 * A block with a `provider` takes payments through the business's own
 * provider connection (Cardcom). A block without one is the dormant Stripe
 * block inherited from OpnForm, and nothing here applies to it.
 *
 * ```
 * {type: payment, provider: cardcom, connection_id, amount_source: fixed |
 *  option_prices | computed, amount, amount_field_id, option_prices: {option
 *  id: price}, max_installments, product_name, document: {mode: none |
 *  cardcom, name_field_id, email_field_id, tax_id_field_id}, prefill:
 *  {name_field_id, email_field_id, phone_field_id}}
 * ```
 */
final class PaymentBlock
{
    public const TYPE = 'payment';

    public const PROVIDER_CARDCOM = 'cardcom';

    public const SOURCE_FIXED = FormPayment::SOURCE_FIXED;

    public const SOURCE_OPTION_PRICES = FormPayment::SOURCE_OPTION_PRICES;

    public const SOURCE_COMPUTED = FormPayment::SOURCE_COMPUTED;

    public const SOURCES = [self::SOURCE_FIXED, self::SOURCE_OPTION_PRICES, self::SOURCE_COMPUTED];

    public const DOCUMENT_NONE = 'none';

    /** The provider issues the receipt or invoice itself. */
    public const DOCUMENT_PROVIDER = 'cardcom';

    public const DOCUMENT_MODES = [self::DOCUMENT_NONE, self::DOCUMENT_PROVIDER];

    public const PRODUCT_NAME_MAX = 250;

    /** Keys a block may carry that point at another field of the same form. */
    public const DOCUMENT_FIELD_KEYS = ['name_field_id', 'email_field_id', 'tax_id_field_id'];

    public const PREFILL_FIELD_KEYS = ['name_field_id', 'email_field_id', 'phone_field_id'];

    /** Is this property a payment block that charges through a provider connection? */
    public static function isProviderBlock(mixed $property): bool
    {
        return is_array($property)
            && ($property['type'] ?? null) === self::TYPE
            && is_string($property['provider'] ?? null)
            && $property['provider'] !== '';
    }

    /** The form's provider payment block, if it has one. */
    public static function find(mixed $properties): ?array
    {
        foreach (is_array($properties) ? $properties : [] as $property) {
            if (self::isProviderBlock($property)) {
                return $property;
            }
        }

        return null;
    }

    public static function ofForm(Form $form): ?array
    {
        return self::find($form->properties);
    }

    public static function formHasBlock(Form $form): bool
    {
        return self::ofForm($form) !== null;
    }

    public static function connectionId(array $block): ?string
    {
        $id = $block['connection_id'] ?? null;

        return is_string($id) && $id !== '' ? $id : null;
    }

    public static function source(array $block): ?string
    {
        $source = $block['amount_source'] ?? null;

        return in_array($source, self::SOURCES, true) ? $source : null;
    }

    public static function maxInstallments(array $block): int
    {
        $max = (int) config('payments.cardcom.max_installments', 12);
        $value = filter_var($block['max_installments'] ?? 1, FILTER_VALIDATE_INT);

        return $value === false ? 1 : max(1, min($max, $value));
    }

    public static function documentMode(array $block): string
    {
        $mode = $block['document']['mode'] ?? null;

        return in_array($mode, self::DOCUMENT_MODES, true) ? $mode : self::DOCUMENT_NONE;
    }

    /** The charge description: the block's own, else the form's title. */
    public static function productName(array $block, ?Form $form = null): string
    {
        $name = is_string($block['product_name'] ?? null) ? trim($block['product_name']) : '';
        if ($name === '' && $form !== null) {
            $name = trim((string) $form->title);
        }

        return mb_substr($name === '' ? 'תשלום' : $name, 0, self::PRODUCT_NAME_MAX);
    }

    /** A field id the block points at, under `document` or `prefill`. */
    public static function fieldRef(array $block, string $group, string $key): ?string
    {
        $value = is_array($block[$group] ?? null) ? ($block[$group][$key] ?? null) : null;

        return is_string($value) && $value !== '' ? $value : null;
    }

    /**
     * An amount the owner typed into the block, as a canonical decimal:
     * a plain number with at most two decimals. Rounding it silently would
     * charge something the owner never wrote, so anything else is refused.
     */
    public static function configuredAmount(mixed $value): ?string
    {
        if (is_int($value)) {
            $value = (string) $value;
        } elseif (is_float($value)) {
            if (!is_finite($value)) {
                return null;
            }
            $value = rtrim(rtrim(sprintf('%.6F', $value), '0'), '.');
        }

        if (!is_string($value)) {
            return null;
        }

        $value = trim($value);
        if (preg_match('/^\d{1,9}(\.\d{1,2})?$/', $value) !== 1) {
            return null;
        }

        try {
            return Money::parse($value, 'amount');
        } catch (MoneyValueException) {
            return null;
        }
    }

    public static function minAmount(): string
    {
        return Money::parse((string) config('payments.cardcom.min_amount', '1.00'), 'min_amount');
    }

    public static function maxAmount(): string
    {
        return Money::parse((string) config('payments.cardcom.max_amount', '50000.00'), 'max_amount');
    }

    public static function withinBounds(string $amount): bool
    {
        return !Money::lessThan($amount, self::minAmount()) && !Money::greaterThan($amount, self::maxAmount());
    }

    /**
     * The block as a respondent's browser may see it: what the summary card
     * needs, never which connection takes the money or where the payer's
     * details are copied to.
     */
    public static function publicView(array $block): array
    {
        unset($block['connection_id'], $block['prefill']);
        if (is_array($block['document'] ?? null)) {
            $block['document'] = ['mode' => self::documentMode($block)];
        }

        return $block;
    }

    /**
     * The properties with every provider block detached from its connection.
     *
     * A connection belongs to one workspace, so a form that leaves it (moved,
     * cloned elsewhere, saved as a template) must not point at it: the copy
     * asks its owner to choose a connection of their own.
     */
    public static function withoutConnections(mixed $properties): mixed
    {
        if (!is_array($properties)) {
            return $properties;
        }

        foreach ($properties as $index => $property) {
            if (self::isProviderBlock($property) && array_key_exists('connection_id', $property)) {
                unset($properties[$index]['connection_id']);
            }
        }

        return $properties;
    }
}
