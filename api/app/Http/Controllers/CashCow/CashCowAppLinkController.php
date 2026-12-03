<?php

namespace App\Http\Controllers\CashCow;

use App\Http\Controllers\Controller;
use App\Http\Resources\CashCow\CashCowAppState;
use App\Models\CashCow\CashCowLinkRequest;
use App\Models\CashCow\CashCowStore;
use App\Service\CashCow\CashCowAvailability;
use App\Service\CashCow\CashCowLinker;
use App\Service\CashCow\CashCowSessionTokens;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The settings page's side of linking: start a request, watch it, give up on
 * it, and disconnect. The approving half lives in
 * {@see CashCowLinkApprovalController}, behind a Formy sign-in.
 */
class CashCowAppLinkController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        $store = self::storeOf($request);

        if (! CashCowAvailability::availableFor($store)) {
            return response()->json([
                'message' => trans('messages.cashcow.errors.unavailable'),
                'code' => 'cashcow.unavailable',
            ], 503);
        }

        ['request' => $linkRequest, 'state' => $state] = CashCowLinker::make()->createRequest($store);

        return response()->json([
            'link_request' => [
                'id' => $linkRequest->id,
                'status' => $linkRequest->status,
                'expires_at' => $linkRequest->expires_at->toIso8601String(),
                // Relative on purpose: the page opens it on its own origin.
                'connect_path' => '/cashcow/connect?state='.$state,
            ],
        ], 201);
    }

    public function show(Request $request, int $linkRequest): JsonResponse
    {
        $found = self::requestOf($request, $linkRequest);
        $store = self::storeOf($request)->fresh();

        return response()->json([
            'link_request' => [
                'id' => $found->id,
                'status' => $found->effectiveStatus(),
                'expires_at' => $found->expires_at->toIso8601String(),
            ],
            'state' => CashCowAppState::build($store),
        ]);
    }

    public function cancel(Request $request, int $linkRequest): JsonResponse
    {
        CashCowLinker::make()->cancel(self::requestOf($request, $linkRequest));

        return response()->json(['state' => CashCowAppState::build(self::storeOf($request)->fresh())]);
    }

    /**
     * Disconnecting from inside CashCow. The page that asked keeps working: it
     * gets a fresh session for the new session version, while every other
     * open session is retired.
     */
    public function destroy(Request $request): JsonResponse
    {
        $store = self::storeOf($request);

        if ($store->isLinked()) {
            $store = CashCowLinker::make()->disconnect($store, null, 'cashcow_app');
        }

        return response()->json([
            'session' => CashCowSessionTokens::fromConfig()->mint($store),
            'state' => CashCowAppState::build($store),
        ]);
    }

    private static function storeOf(Request $request): CashCowStore
    {
        return $request->attributes->get('cashcow_store');
    }

    private static function requestOf(Request $request, int $id): CashCowLinkRequest
    {
        return CashCowLinkRequest::query()
            ->where('cashcow_store_id', self::storeOf($request)->id)
            ->findOrFail($id);
    }
}
