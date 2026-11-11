<?php

namespace App\Http\Controllers\CashCow;

use App\Http\Controllers\Controller;
use App\Service\CashCow\Api\CashCowApi;
use App\Service\CashCow\Api\CashCowApiException;
use App\Service\CashCow\Api\CashCowProduct;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

/**
 * The store's products, for "only on these products" and "only orders with
 * these products".
 *
 * CashCow's product list is live but undocumented, so this never fails the
 * page: no catalogue simply means `available: false`, and the pickers fall
 * back to what the merchant can type or what recent orders show.
 */
class CashCowAppCatalogController extends Controller
{
    use ResolvesLinkedCashCowStore;

    private const PAGES = 4;

    private const CACHE_SECONDS = 600;

    public function products(Request $request, CashCowApi $api): JsonResponse
    {
        $store = $this->linkedStore($request);

        if ($store->account_token === null) {
            return response()->json(['available' => false, 'products' => []]);
        }

        $products = Cache::remember(
            'cashcow:catalog:'.$store->id.':'.$store->account_token_fingerprint,
            self::CACHE_SECONDS,
            function () use ($api, $store): ?array {
                $all = [];

                try {
                    for ($page = 1; $page <= self::PAGES; $page++) {
                        $batch = $api->products((string) $store->account_token, (int) $store->cashcow_store_id, $page, 50);
                        array_push($all, ...$batch);

                        if (count($batch) < 50) {
                            break;
                        }
                    }
                } catch (CashCowApiException) {
                    return $all === [] ? null : array_map(fn (CashCowProduct $product) => $product->toArray(), $all);
                }

                return array_map(fn (CashCowProduct $product) => $product->toArray(), $all);
            },
        );

        return response()->json([
            'available' => $products !== null,
            'products' => $products ?? [],
        ]);
    }
}
