<?php

namespace App\Service\CashCow;

use App\Service\CashCow\Api\CashCowApiOrder;

/**
 * The order details a merchant can put into a form, by key, with the values a
 * given order supplies.
 *
 * Keys are stable (they are stored in a rule's field map); labels are what the
 * mapping table shows; values are plain strings shaped for the field types
 * they usually land in — a date as YYYY-MM-DD, an amount as a bare number, the
 * products one per line.
 */
final class CashCowOrderData
{
    public const KEYS = [
        'customer_full_name' => 'שם מלא',
        'customer_first_name' => 'שם פרטי',
        'customer_last_name' => 'שם משפחה',
        'customer_email' => 'אימייל',
        'customer_phone' => 'טלפון',
        'address_full' => 'כתובת מלאה',
        'city' => 'עיר',
        'order_id' => 'מספר הזמנה',
        'order_date' => 'תאריך ההזמנה',
        'order_total' => 'סכום ההזמנה',
        'products' => 'המוצרים שהוזמנו',
        'payment_method' => 'אמצעי תשלום',
        'shipping_method' => 'אפשרות משלוח',
        'customer_note' => 'הערות הלקוח',
        'extra_1' => 'שדה נוסף 1',
        'extra_2' => 'שדה נוסף 2',
        'extra_3' => 'שדה נוסף 3',
        'extra_4' => 'שדה נוסף 4',
        'extra_5' => 'שדה נוסף 5',
        'extra_6' => 'שדה נוסף 6',
    ];

    /** CashCow's own words for its order statuses (TRA.App.he.js). */
    public const STATUS_LABELS = [
        CashCowApiOrder::STATUS_PHONE_OR_TRANSFER => 'הזמנה חדשה (טלפונית או העברה בנקאית)',
        CashCowApiOrder::STATUS_LEAD => 'ליד',
        CashCowApiOrder::STATUS_PAID => 'שולם',
        CashCowApiOrder::STATUS_ERROR => 'שגיאה',
        CashCowApiOrder::STATUS_DELIVERED => 'נשלח',
        CashCowApiOrder::STATUS_PENDING_REVIEW => 'ממתין לאישור',
        CashCowApiOrder::STATUS_CANCELLED => 'בוטל',
        CashCowApiOrder::STATUS_CLAIMED => 'מומש',
    ];

    /** The statuses a rule may send on. Leads, errors and cancellations never are. */
    public const SENDABLE_STATUSES = [
        CashCowApiOrder::STATUS_PAID,
        CashCowApiOrder::STATUS_DELIVERED,
        CashCowApiOrder::STATUS_PENDING_REVIEW,
        CashCowApiOrder::STATUS_PHONE_OR_TRANSFER,
        CashCowApiOrder::STATUS_CLAIMED,
    ];

    private const PAYMENT_LABELS = [
        1 => 'PayPal',
        3 => 'הזמנה טלפונית',
        4 => 'העברה בנקאית',
        6 => 'PayPal',
        58 => 'ביט',
        799 => 'ללא תשלום',
    ];

    /** @return array<string,string> key => value, only for values the order has */
    public static function values(CashCowApiOrder $order): array
    {
        $address = implode(', ', array_filter([
            $order->street ?? $order->address,
            self::joinNonEmpty([
                $order->floor ? 'קומה '.$order->floor : null,
                $order->apartment ? 'דירה '.$order->apartment : null,
            ], ' '),
            $order->city,
            $order->zip,
        ]));

        $values = [
            'customer_full_name' => $order->fullName(),
            'customer_first_name' => $order->firstName,
            'customer_last_name' => $order->lastName,
            'customer_email' => $order->email,
            'customer_phone' => $order->phone,
            'address_full' => $address !== '' ? $address : null,
            'city' => $order->city,
            'order_id' => (string) $order->id,
            'order_date' => $order->orderedAt?->setTimezone(CashCowDates::ZONE)->format('Y-m-d'),
            'order_total' => $order->total === null ? null : self::amount($order->total),
            'products' => self::products($order->products),
            'payment_method' => self::payment($order->paymentOptionType),
            'shipping_method' => $order->shippingName,
            'customer_note' => $order->customerNote,
        ];

        foreach ($order->extraFields as $n => $value) {
            $values['extra_'.$n] = $value;
        }

        return array_filter($values, fn ($value) => is_string($value) && $value !== '');
    }

    /**
     * The prefill a rule's field map yields for an order: field id => value.
     *
     * @param  array<string,string>  $fieldMap
     * @return array<string,string>
     */
    public static function prefill(array $fieldMap, CashCowApiOrder $order): array
    {
        $values = self::values($order);
        $prefill = [];

        foreach ($fieldMap as $key => $fieldId) {
            if (isset(self::KEYS[$key], $values[$key]) && is_string($fieldId) && $fieldId !== '') {
                $prefill[$fieldId] = $values[$key];
            }
        }

        return $prefill;
    }

    /** @param list<array{name:string,qty:int,options:?string}> $products */
    public static function products(array $products): ?string
    {
        $lines = array_map(function (array $product): string {
            $line = ($product['qty'] > 1 ? $product['qty'].' × ' : '').$product['name'];

            return $product['options'] ? $line.' ('.$product['options'].')' : $line;
        }, $products);

        return $lines === [] ? null : implode("\n", $lines);
    }

    public static function amount(float $amount): string
    {
        $text = number_format($amount, 2, '.', '');

        return str_ends_with($text, '.00') ? substr($text, 0, -3) : $text;
    }

    private static function payment(?int $type): ?string
    {
        if ($type === null) {
            return null;
        }

        return self::PAYMENT_LABELS[$type] ?? 'כרטיס אשראי';
    }

    /** @param list<?string> $parts */
    private static function joinNonEmpty(array $parts, string $glue): ?string
    {
        $parts = array_filter($parts, fn ($part) => is_string($part) && $part !== '');

        return $parts === [] ? null : implode($glue, $parts);
    }
}
