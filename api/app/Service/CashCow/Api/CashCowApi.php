<?php

namespace App\Service\CashCow\Api;

use SensitiveParameter;

/**
 * The part of CashCow's REST API Formy uses. Every call is made on one
 * merchant's behalf with their account token.
 *
 * @see https://api.cashcow.co.il/Home/Api
 */
interface CashCowApi
{
    /**
     * @throws CashCowApiException
     */
    public function accountInfo(#[SensitiveParameter] string $accountToken): CashCowAccount;

    /**
     * One page of the store's products from `GET /Products/GetProducts`.
     *
     * Live but undocumented: callers must treat any failure as "no catalogue"
     * and fall back to what they can learn from orders.
     *
     * @return list<CashCowProduct>
     *
     * @throws CashCowApiException
     */
    public function products(#[SensitiveParameter] string $accountToken, int $storeId, int $page = 1, int $pageSize = 50): array;

    /**
     * Orders from `GET /Stores/Orders`, newest first, at most 20 a page.
     *
     * @param  list<int>  $statuses  only orders in these statuses; empty for all
     * @param  int|null  $orderId  one order by its number
     * @param  int|null  $days  orders from the last N days (CashCow caps it at 60)
     * @return array{orders: list<CashCowApiOrder>, total: int}
     *
     * @throws CashCowApiException
     */
    public function orders(
        #[SensitiveParameter] string $accountToken,
        int $storeId,
        array $statuses = [],
        ?int $orderId = null,
        ?int $days = null,
        int $page = 1,
    ): array;
}
