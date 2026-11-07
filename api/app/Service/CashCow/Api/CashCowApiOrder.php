<?php

namespace App\Service\CashCow\Api;

use App\Service\CashCow\CashCowDates;
use Carbon\CarbonImmutable;

/**
 * One order as CashCow reports it, from `/Stores/Orders` or an AppMarket event.
 *
 * Both surfaces use the same .NET object, PascalCase and all, so one reader
 * serves both. Every field is optional: CashCow documents the shape but not
 * which parts are filled, and an order without a phone is ordinary.
 */
final class CashCowApiOrder
{
    public const STATUS_PHONE_OR_TRANSFER = 1;

    public const STATUS_LEAD = 2;

    public const STATUS_PAID = 4;

    public const STATUS_ERROR = 5;

    public const STATUS_DELIVERED = 6;

    public const STATUS_PENDING_REVIEW = 7;

    public const STATUS_CANCELLED = 8;

    public const STATUS_CLAIMED = 9;

    /**
     * @param  list<array{id:?string,name:string,qty:int,total:?float,options:?string}>  $products
     * @param  array<int,string>  $extraFields
     */
    public function __construct(
        public readonly int $id,
        public readonly int $status,
        public readonly ?string $firstName,
        public readonly ?string $lastName,
        public readonly ?string $email,
        public readonly ?string $phone,
        public readonly ?string $address,
        public readonly ?string $street,
        public readonly ?string $floor,
        public readonly ?string $apartment,
        public readonly ?string $city,
        public readonly ?string $zip,
        public readonly ?CarbonImmutable $orderedAt,
        public readonly ?float $total,
        public readonly ?int $paymentOptionType,
        public readonly ?string $shippingName,
        public readonly ?string $customerNote,
        public readonly array $products,
        public readonly array $extraFields,
    ) {}

    /** @param array<string,mixed> $row */
    public static function fromResponse(array $row): ?self
    {
        $id = filter_var($row['Id'] ?? $row['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        $status = filter_var($row['OrderStatus'] ?? $row['order_status'] ?? null, FILTER_VALIDATE_INT);

        if ($id === false || $status === false) {
            return null;
        }

        $extra = [];
        foreach (range(1, 6) as $n) {
            $value = self::text($row['ExtraField'.$n] ?? null, 500);
            if ($value !== null) {
                $extra[$n] = $value;
            }
        }

        $email = self::text($row['Email'] ?? null, 254);
        $total = $row['TotalPrice'] ?? null;
        $payment = filter_var($row['PaymentOptionType'] ?? null, FILTER_VALIDATE_INT);

        return new self(
            id: $id,
            status: $status,
            firstName: self::text($row['FirstName'] ?? null, 120),
            lastName: self::text($row['LastName'] ?? null, 120),
            email: $email !== null && filter_var($email, FILTER_VALIDATE_EMAIL) ? mb_strtolower($email) : null,
            phone: self::text($row['Phone'] ?? null, 32),
            address: self::text($row['Address'] ?? null, 300),
            street: self::text($row['StreetNameAndNumber'] ?? null, 200),
            floor: self::text($row['FloorNumber'] ?? null, 20),
            apartment: self::text($row['ApartmentNumber'] ?? null, 20),
            city: self::text($row['City'] ?? null, 120),
            zip: self::text($row['ZipCode'] ?? null, 20),
            orderedAt: CashCowDates::parse($row['OrderDate'] ?? null),
            total: is_numeric($total) ? round((float) $total, 2) : null,
            paymentOptionType: $payment === false ? null : $payment,
            shippingName: self::text($row['ShippingTypeName'] ?? null, 120),
            customerNote: self::text($row['CustomerInstructions'] ?? null, 1000),
            products: self::products($row['Products'] ?? []),
            extraFields: $extra,
        );
    }

    public function fullName(): ?string
    {
        $name = trim(($this->firstName ?? '').' '.($this->lastName ?? ''));

        return $name === '' ? null : $name;
    }

    /** @return list<array{id:?string,name:string,qty:int,total:?float,options:?string}> */
    private static function products(mixed $rows): array
    {
        $products = [];

        foreach (is_array($rows) ? array_slice($rows, 0, 100) : [] as $row) {
            if (! is_array($row)) {
                continue;
            }

            $name = self::text($row['Name'] ?? $row['name'] ?? null, 190);

            if ($name === null) {
                continue;
            }

            $id = $row['Id'] ?? $row['ProductId'] ?? $row['product_id'] ?? null;
            $qty = filter_var($row['Qty'] ?? $row['Quantity'] ?? 1, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
            $total = $row['Total'] ?? null;

            $products[] = [
                'id' => (is_int($id) || (is_string($id) && ctype_digit($id))) ? (string) $id : null,
                'name' => $name,
                'qty' => $qty === false ? 1 : $qty,
                'total' => is_numeric($total) ? round((float) $total, 2) : null,
                'options' => self::options($row['Attributes'] ?? $row['Attrs'] ?? null),
            ];
        }

        return $products;
    }

    /** "מידה: M, צבע: כחול" from whichever attribute shape CashCow sent. */
    private static function options(mixed $attributes): ?string
    {
        if (is_string($attributes)) {
            return self::text($attributes, 200);
        }

        if (! is_array($attributes)) {
            return null;
        }

        $parts = [];
        foreach (array_slice($attributes, 0, 10) as $attribute) {
            if (! is_array($attribute)) {
                continue;
            }
            $label = self::text($attribute['attribute_display_name'] ?? $attribute['Name'] ?? $attribute['name'] ?? null, 60);
            $value = self::text($attribute['value'] ?? $attribute['Value'] ?? $attribute['OptionText'] ?? null, 60);
            if ($value !== null) {
                $parts[] = $label !== null ? $label.': '.$value : $value;
            }
        }

        return $parts === [] ? null : implode(', ', $parts);
    }

    private static function text(mixed $value, int $max): ?string
    {
        if (! is_string($value) && ! is_int($value) && ! is_float($value)) {
            return null;
        }

        $text = trim(html_entity_decode(strip_tags((string) $value), ENT_QUOTES | ENT_HTML5, 'UTF-8'));

        return $text === '' ? null : mb_substr($text, 0, $max);
    }
}
