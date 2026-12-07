<?php

namespace App\Service\Billing;

/**
 * Flattens a Paddle transaction into the handful of fields a dunning email
 * actually quotes back to the customer.
 *
 * Lived on the Make.com webhook job until the email engine replaced it. It is
 * here rather than inline in the callers because two of them — the Paddle
 * webhook and the daily sweep — must produce byte-identical payloads, otherwise
 * the day-3 nudge quotes a different amount than the one the customer already
 * received.
 */
class PaddleTransactionContext
{
    /**
     * @param  array  $data  A Paddle transaction as returned by the API.
     */
    public static function fromTransaction(array $data): array
    {
        $payment = self::failedPayment($data);

        $amountMinor = $data['details']['totals']['grand_total'] ?? null;
        $currency = $data['currency_code'] ?? null;

        return [
            'transaction_id' => $data['id'] ?? null,
            'amount_minor' => $amountMinor,
            'currency' => $currency,
            'error_code' => $payment['error_code'] ?? null,
            'method' => $payment['method_details']['type'] ?? null,
            'failed_at' => $data['billed_at'] ?? ($data['created_at'] ?? null),
            // Nested so it merges onto the `subscription` context the templates
            // read. The dunning emails quote `{{ subscription.amount }}`, and
            // for a while this class only exposed the raw minor units at the
            // top level — so every past-due email shipped with "סכום: " and
            // nothing after it.
            'subscription' => [
                'amount' => self::formatAmount($amountMinor, $currency),
            ],
        ];
    }

    /**
     * Paddle quotes money in minor units. Rendered with the symbol first, which
     * is how a price is written in Israel, and without decimals when there are
     * none to show — "₪49", not "₪49.00".
     */
    public static function formatAmount(mixed $amountMinor, ?string $currency): ?string
    {
        if ($amountMinor === null || ! is_numeric($amountMinor)) {
            return null;
        }

        $major = ((int) $amountMinor) / 100;

        $symbol = match (strtoupper((string) $currency)) {
            'ILS' => '₪',
            'USD' => '$',
            'EUR' => '€',
            'GBP' => '£',
            // An unknown currency is still better quoted than dropped.
            default => $currency ? $currency.' ' : '',
        };

        return $symbol.number_format($major, fmod($major, 1.0) === 0.0 ? 0 : 2);
    }

    /**
     * Paddle lists every attempt on the transaction; the decline reason we want
     * is the most recent errored one.
     */
    private static function failedPayment(array $data): array
    {
        foreach (array_reverse($data['payments'] ?? []) as $payment) {
            if (($payment['status'] ?? null) === 'error') {
                return $payment;
            }
        }

        return [];
    }
}
