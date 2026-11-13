<?php

namespace App\Http\Controllers\CashCow;

use App\Http\Controllers\Controller;
use App\Http\Resources\CashCow\CashCowAppState;
use App\Models\CashCow\CashCowStore;
use App\Service\CashCow\Api\CashCowApiException;
use App\Service\CashCow\CashCowAvailability;
use App\Service\CashCow\CashCowLauncher;
use App\Service\CashCow\CashCowLaunchRefusedException;
use App\Service\CashCow\InvalidSignedRequestException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

/**
 * The settings page's entry point: trade CashCow's signed_request for a store
 * session, and read the page's state with it.
 *
 * The signed_request arrives in a POST body, not the URL: the page strips it
 * from its own address before calling, so it never sits in a history entry,
 * a referrer or an access log longer than the one GET CashCow made.
 */
class CashCowAppSessionController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'signed_request' => ['required', 'string', 'max:'.max(256, (int) config('cashcow.signed_request_max_bytes', 4096))],
        ]);

        if (! CashCowAvailability::enabled()) {
            return self::refusal('unavailable', 503);
        }

        try {
            ['store' => $store, 'session' => $session] = CashCowLauncher::make()->launch($validated['signed_request']);
        } catch (InvalidSignedRequestException $exception) {
            Log::info('cashcow.launch.rejected', ['reason' => $exception->reason]);

            return self::refusal('launch_invalid', 401);
        } catch (CashCowLaunchRefusedException) {
            return self::refusal('unavailable', 403);
        } catch (CashCowApiException $exception) {
            return $exception->isAccessLost()
                ? self::refusal('access_refused', 403)
                : self::refusal('cashcow_unreachable', 502);
        }

        return response()->json([
            'session' => $session,
            'state' => CashCowAppState::build($store),
        ]);
    }

    public function show(Request $request): JsonResponse
    {
        /** @var CashCowStore $store */
        $store = $request->attributes->get('cashcow_store');

        return response()->json(['state' => CashCowAppState::build($store)]);
    }

    private static function refusal(string $code, int $status): JsonResponse
    {
        return response()->json([
            'message' => trans('messages.cashcow.errors.'.$code),
            'code' => 'cashcow.'.$code,
        ], $status);
    }
}
