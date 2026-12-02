<?php

namespace App\Service\CashCow\Api;

use Illuminate\Support\Facades\Cache;
use SensitiveParameter;

/**
 * A pretend CashCow for local development, screenshots and the dev harness.
 *
 * Any token answers as the same demo store, except tokens starting with
 * `revoked`, which answer as CashCow does once a merchant removes the app.
 * {@see CashCowApiFactory} refuses to hand this out in production.
 */
class FakeCashCowApi implements CashCowApi
{
    public const STORE_ID = 424242;

    public function accountInfo(#[SensitiveParameter] string $accountToken): CashCowAccount
    {
        if (str_starts_with($accountToken, 'revoked')) {
            throw new CashCowApiException(CashCowApiException::UNAUTHORIZED, 'Accounts/Info', 401);
        }

        return new CashCowAccount(
            storeId: self::STORE_ID,
            accountId: 'demo-account',
            companyName: 'הסדנה של נועה',
            firstName: 'נועה',
            lastName: 'לוי',
            email: 'noa@example.test',
            storeUrls: ['https://www.noa-workshop.example.test'],
            pricePlanId: 2,
        );
    }

    public function products(#[SensitiveParameter] string $accountToken, int $storeId, int $page = 1, int $pageSize = 50): array
    {
        if ($page > 1) {
            return [];
        }

        return [
            new CashCowProduct('5101', 'סדנת קרמיקה למתחילים', 'CER-101', 'https://www.noa-workshop.example.test/p/ceramics-101', null),
            new CashCowProduct('5102', 'סדנת אובניים — 4 מפגשים', 'WHEEL-4', 'https://www.noa-workshop.example.test/p/wheel-4', null),
            new CashCowProduct('5103', 'ערכת זיגוג ביתית', 'GLAZE-KIT', 'https://www.noa-workshop.example.test/p/glaze-kit', null),
            new CashCowProduct('5104', 'שובר מתנה', 'GIFT', 'https://www.noa-workshop.example.test/p/gift-card', null),
        ];
    }

    /** Orders a test added, on top of the seeded three. */
    public static array $extraOrders = [];

    /** Where `cashcow:dev-order` keeps the orders it places, newest first. */
    public const DEV_ORDERS_CACHE_KEY = 'cashcow:fake:dev-orders';

    /** @param array<string,mixed> $row */
    public static function placeDevOrder(array $row): void
    {
        $orders = Cache::get(self::DEV_ORDERS_CACHE_KEY, []);
        array_unshift($orders, $row);
        Cache::put(self::DEV_ORDERS_CACHE_KEY, array_slice($orders, 0, 50), now()->addDays(7));
    }

    public static function nextDevOrderId(): int
    {
        $orders = Cache::get(self::DEV_ORDERS_CACHE_KEY, []);

        return max([90300, ...array_map(fn (array $row) => (int) ($row['Id'] ?? 0), $orders)]) + 1;
    }

    public function orders(
        #[SensitiveParameter] string $accountToken,
        int $storeId,
        array $statuses = [],
        ?int $orderId = null,
        ?int $days = null,
        int $page = 1,
    ): array {
        if (str_starts_with($accountToken, 'revoked')) {
            throw new CashCowApiException(CashCowApiException::UNAUTHORIZED, 'Stores/Orders', 401);
        }

        $rows = array_merge(self::$extraOrders, Cache::get(self::DEV_ORDERS_CACHE_KEY, []), [
            self::row(90231, CashCowApiOrder::STATUS_PAID, 'דנה', 'כהן', 'dana@example.test', '0522345678', 189.0, '-35 minutes', [['Id' => 5101, 'Name' => 'סדנת קרמיקה למתחילים', 'Qty' => 1, 'Total' => 189]]),
            self::row(90227, CashCowApiOrder::STATUS_PHONE_OR_TRANSFER, 'יוסי', 'לוי', 'yossi@example.test', '0533531067', 420.0, '-3 hours', [['Id' => 5102, 'Name' => 'סדנת אובניים — 4 מפגשים', 'Qty' => 1, 'Total' => 420]]),
            self::row(90219, CashCowApiOrder::STATUS_DELIVERED, 'מיכל', 'אברהם', 'michal@example.test', '0532345678', 119.8, '-2 days', [['Id' => 5103, 'Name' => 'ערכת זיגוג ביתית', 'Qty' => 2, 'Total' => 119.8]]),
        ]);

        $orders = array_values(array_filter(
            array_map(fn (array $row) => CashCowApiOrder::fromResponse($row), $rows),
            fn (?CashCowApiOrder $order) => $order !== null
                && ($statuses === [] || in_array($order->status, $statuses, true))
                && ($orderId === null || $order->id === $orderId),
        ));

        return ['orders' => $page > 1 ? [] : $orders, 'total' => count($orders)];
    }

    /** @param list<array<string,mixed>> $products */
    public static function row(int $id, int $status, string $first, string $last, string $email, string $phone, float $total, string $when, array $products): array
    {
        return [
            'Id' => $id,
            'OrderStatus' => $status,
            'FirstName' => $first,
            'LastName' => $last,
            'Email' => $email,
            'Phone' => $phone,
            'StreetNameAndNumber' => 'הרצל 12',
            'City' => 'תל אביב',
            'ZipCode' => '6100000',
            'OrderDate' => now()->modify($when)->setTimezone('Asia/Jerusalem')->format('Y-m-d\TH:i:s.v'),
            'TotalPrice' => $total,
            'PaymentOptionType' => 14,
            'ShippingTypeName' => 'איסוף עצמי',
            'Products' => $products,
        ];
    }
}
