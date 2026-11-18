<?php

namespace App\Http\Controllers\CashCow;

use App\Http\Controllers\Controller;
use App\Service\CashCow\CashCowPreviewTokens;
use App\Service\CashCow\CashCowStorefrontConfig;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * The storefront loader's one call: which placements this store shows.
 *
 * Fetched by every visitor of every connected store, so it is cheap by design:
 * a one-minute server cache, the same in HTTP with a long stale-while-
 * revalidate, and an ETag. A preview request (the merchant looking at paused
 * placements on their live store) is never cached anywhere.
 */
class CashCowStorefrontController extends Controller
{
    public function show(Request $request): JsonResponse|Response
    {
        $storeId = filter_var($request->query('store'), FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);

        if ($storeId === false) {
            return response()->json(['message' => 'store is required'], 422);
        }

        $preview = CashCowPreviewTokens::fromConfig()->validFor((string) $request->query('preview', ''), $storeId);
        $config = CashCowStorefrontConfig::for($storeId, $preview);
        $body = json_encode($config, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $etag = '"'.md5((string) $body).'"';

        $headers = $preview
            ? ['Cache-Control' => 'no-store']
            : [
                'Cache-Control' => 'public, max-age=60, stale-while-revalidate=600',
                'ETag' => $etag,
            ];

        if (! $preview && $request->headers->get('If-None-Match') === $etag) {
            return response('', 304, $headers);
        }

        return response()->json($config, 200, $headers, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
}
