<?php

namespace App\Service\Payments;

use App\Models\Forms\Form;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use App\Service\Money\Money;

/**
 * One response's payment, in the words each owner surface uses: the export's
 * columns, the integrations' `payment` object and the email's summary line.
 *
 * Every surface reads the same server record, so a spreadsheet, a Make
 * scenario and the owner's inbox never disagree with the table. Nothing here
 * unlocks anything: no resume token, no webhook secret, and no card number
 * beyond its last four digits.
 */
final class PaymentFacts
{
    /** Column ids are prefixed so they can never collide with a field id. */
    public const COLUMN_PREFIX = 'payment.';

    /** The export's columns, in order, and how a spreadsheet should read each. */
    public const COLUMNS = [
        'status' => 'text',
        'amount' => 'number',
        'currency' => 'text',
        'installments' => 'number',
        'transaction_id' => 'text',
        'approval_number' => 'text',
        'card_last4' => 'text',
        'card_brand' => 'text',
        'document_number' => 'text',
        'paid_at' => 'datetime',
        'test_mode' => 'text',
    ];

    /** @return list<array{id: string, label: string, type: string}> */
    public static function columns(): array
    {
        $columns = [];
        foreach (self::COLUMNS as $key => $type) {
            $columns[] = [
                'id' => self::COLUMN_PREFIX.$key,
                'label' => trans('messages.payments.export.'.$key),
                'type' => $type,
            ];
        }

        return $columns;
    }

    public static function isColumn(string $id): bool
    {
        return str_starts_with($id, self::COLUMN_PREFIX)
            && array_key_exists(substr($id, strlen(self::COLUMN_PREFIX)), self::COLUMNS);
    }

    /**
     * One export cell. A raw (JSON) export keeps codes, booleans and ISO
     * times; a spreadsheet reads words, with times in the same shape as the
     * response's own "created at" column so the two sort together.
     */
    public static function cell(?FormPayment $payment, string $id, bool $raw): mixed
    {
        if ($payment === null) {
            return $raw ? null : '';
        }

        $paid = self::paidAttempt($payment);
        $value = match (substr($id, strlen(self::COLUMN_PREFIX))) {
            'status' => $raw ? $payment->status : self::statusLabel($payment->status),
            'amount' => Money::fromMinor(self::amountMinor($payment, $paid)),
            'currency' => $payment->currency,
            'installments' => $paid?->installments,
            'transaction_id' => $paid?->transaction_id,
            'approval_number' => $paid?->approval_number,
            'card_last4' => $paid?->card_last4,
            'card_brand' => $paid?->card_brand,
            'document_number' => $paid?->document_number,
            'paid_at' => $payment->paid_at === null ? null
                : ($raw ? $payment->paid_at->toISOString() : $payment->paid_at->format('Y-m-d H:i')),
            'test_mode' => $raw ? (bool) $payment->test_mode
                : ($payment->test_mode ? trans('messages.payments.export.test_yes') : ''),
            default => null,
        };

        return $raw ? $value : ($value ?? '');
    }

    /**
     * The `payment` object integrations receive. The amount is what was
     * charged once the payment is verified and what is owed until then; the
     * status says which.
     *
     * @return array<string, mixed>|null
     */
    public static function payload(?FormPayment $payment): ?array
    {
        if ($payment === null) {
            return null;
        }

        $paid = self::paidAttempt($payment);

        return [
            'provider' => $payment->provider,
            'status' => $payment->status,
            'test_mode' => (bool) $payment->test_mode,
            'amount' => Money::fromMinor(self::amountMinor($payment, $paid)),
            'currency' => $payment->currency,
            'product_name' => $payment->product_name,
            'installments' => $paid?->installments,
            'transaction_id' => $paid?->transaction_id,
            'approval_number' => $paid?->approval_number,
            'card_last4' => $paid?->card_last4,
            'card_brand' => $paid?->card_brand,
            'paid_at' => $payment->paid_at?->toISOString(),
            'document' => $paid === null || $paid->document_number === null ? null : [
                'type' => $paid->document_type,
                'number' => $paid->document_number,
                'url' => $paid->document_url,
            ],
        ];
    }

    /**
     * An example `payment` object for an automation's sample, when the form
     * takes payments but nobody has answered it yet: the person mapping a
     * scenario sees the fields a real delivery will carry. Never delivered.
     *
     * @return array<string, mixed>|null
     */
    public static function sample(Form $form): ?array
    {
        $block = PaymentBlock::ofForm($form);
        if ($block === null) {
            return null;
        }

        $amount = PaymentBlock::source($block) === PaymentBlock::SOURCE_FIXED
            ? PaymentBlock::configuredAmount($block['amount'] ?? null)
            : null;

        return [
            'provider' => (string) $block['provider'],
            'status' => FormPayment::STATUS_PAID,
            'test_mode' => false,
            'amount' => $amount ?? '180.00',
            'currency' => 'ILS',
            'product_name' => PaymentBlock::productName($block, $form),
            'installments' => 1,
            'transaction_id' => '123456789',
            'approval_number' => '0012345',
            'card_last4' => '0000',
            'card_brand' => 'Visa',
            'paid_at' => now()->startOfMinute()->toISOString(),
            'document' => PaymentBlock::documentMode($block) === PaymentBlock::DOCUMENT_PROVIDER
                ? ['type' => 'TaxInvoiceAndReceipt', 'number' => '1001', 'url' => null]
                : null,
        ];
    }

    /**
     * "שולם ₪180 · 3 תשלומים · עסקה 123456": one line for the emails that
     * follow a verified payment. Null until the payment is verified.
     */
    public static function summary(?FormPayment $payment): ?string
    {
        if ($payment === null || ! $payment->isPaid()) {
            return null;
        }

        $paid = self::paidAttempt($payment);
        $parts = [trans('messages.payments.summary.paid', ['amount' => Money::formatIls(self::amountMinor($payment, $paid))])];
        if (($paid?->installments ?? 1) > 1) {
            $parts[] = trans('messages.payments.summary.installments', ['count' => $paid->installments]);
        }
        if (filled($paid?->transaction_id)) {
            $parts[] = trans('messages.payments.summary.transaction', ['number' => $paid->transaction_id]);
        }
        if ($payment->test_mode) {
            $parts[] = trans('messages.payments.summary.test');
        }

        return implode(' · ', $parts);
    }

    public static function statusLabel(?string $status): string
    {
        return in_array($status, FormPayment::STATUSES, true)
            ? trans('messages.payments.status.'.$status)
            : '';
    }

    private static function paidAttempt(FormPayment $payment): ?PaymentAttempt
    {
        if ($payment->paid_attempt_id === null) {
            return null;
        }

        return $payment->relationLoaded('paidAttempt') ? $payment->paidAttempt : $payment->paidAttempt()->first();
    }

    private static function amountMinor(FormPayment $payment, ?PaymentAttempt $paid): int
    {
        return (int) ($paid?->paid_amount_minor ?? $payment->amount_minor);
    }
}
