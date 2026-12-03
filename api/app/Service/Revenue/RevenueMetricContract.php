<?php

namespace App\Service\Revenue;

use Money\Currencies\ISOCurrencies;
use Money\Currency;

class RevenueMetricContract
{
    public const VERSION = 'local-financial-evidence-v1';

    public const EXCLUSION_POLICY = 'seo-eligible-users-v1';

    public const EXCLUDED_DOMAINS = ['example.test', 'example.com', 'formy.co.il', 'codepal.ai'];

    /**
     * Numeric shape and sign are evidence even when a value cannot safely be
     * summed as Paddle integer minor units. Never round or discard negatives.
     *
     * @return array{shape: string, sign: ?int, minor_units: ?int}
     */
    public static function amount(mixed $value): array
    {
        if (is_int($value)) {
            $value = (string) $value;
        }
        if (!is_string($value) || !preg_match('/^-?[0-9]+(?:\.[0-9]+)?$/D', $value)) {
            return [
                'shape' => is_string($value) && is_numeric($value) ? 'unsupported_numeric' : 'malformed',
                'sign' => null,
                'minor_units' => null,
            ];
        }

        $negative = str_starts_with($value, '-');
        $digits = ltrim(str_replace(['-', '.'], '', $value), '0');
        $sign = $digits === '' ? 0 : ($negative ? -1 : 1);
        if (str_contains($value, '.')) {
            return ['shape' => 'decimal_numeric', 'sign' => $sign, 'minor_units' => null];
        }

        $limit = $negative ? substr((string) PHP_INT_MIN, 1) : (string) PHP_INT_MAX;
        if (strlen($digits) > strlen($limit)
            || (strlen($digits) === strlen($limit) && strcmp($digits, $limit) > 0)) {
            return ['shape' => 'out_of_range_integer', 'sign' => $sign, 'minor_units' => null];
        }

        return ['shape' => 'integer', 'sign' => $sign, 'minor_units' => (int) $value];
    }

    public static function add(?int $sum, int $value): ?int
    {
        if ($sum === null
            || ($value > 0 && $sum > PHP_INT_MAX - $value)
            || ($value < 0 && $sum < PHP_INT_MIN - $value)) {
            return null;
        }

        return $sum + $value;
    }

    public static function currency(mixed $value): ?string
    {
        return is_string($value)
            && preg_match('/^[A-Z]{3}$/D', $value)
            && (new ISOCurrencies())->contains(new Currency($value))
                ? $value
                : null;
    }

    public static function subtract(int $left, int $right): ?int
    {
        if (($right > 0 && $left < PHP_INT_MIN + $right)
            || ($right < 0 && $left > PHP_INT_MAX + $right)) {
            return null;
        }

        return $left - $right;
    }

    public static function unavailableOutcomes(): array
    {
        return [
            'captured_payment_accounts' => self::unavailable('payment_attempts_not_recorded'),
            'settled_customer_accounts' => self::unavailable('seller_settlement_not_recorded'),
            'refunds' => self::unavailable('adjustments_not_reconciled'),
            'credits' => self::unavailable('adjustments_not_reconciled'),
            'chargebacks' => self::unavailable('adjustments_not_reconciled'),
            'net_retained_revenue' => self::unavailable('captures_and_adjustments_not_reconciled'),
            'net_mrr' => self::unavailable('recurring_periods_and_adjustments_not_reconciled'),
        ];
    }

    public static function unavailable(string $reason): array
    {
        return ['value' => null, 'status' => 'unavailable', 'reason' => $reason];
    }
}
