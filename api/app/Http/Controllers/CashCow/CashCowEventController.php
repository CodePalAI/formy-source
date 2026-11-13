<?php

namespace App\Http\Controllers\CashCow;

use App\Http\Controllers\Controller;
use App\Jobs\CashCow\LocateCashCowOrderJob;
use App\Service\CashCow\CashCowAvailability;
use App\Service\CashCow\CashCowObjectLiteral;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

/**
 * CashCow's "payment completed" AppMarket event.
 *
 * The URL is registered once for the whole app, so it cannot name a store,
 * and the payload does not either. The path carries a random secret only to
 * keep scanners out; nothing in the body is trusted beyond the order number,
 * which is looked up in each connected store's own API. Every parseable call
 * gets a 200 at once — CashCow documents no retries, and the poller is the
 * safety net either way.
 */
class CashCowEventController extends Controller
{
    private const MAX_BYTES = 262144;

    public function paymentCompleted(Request $request, string $secret): JsonResponse
    {
        $expected = (string) config('cashcow.event_secret', '');

        if ($expected === '' || ! hash_equals($expected, $secret)) {
            return response()->json(['message' => 'Not found'], 404);
        }

        if (strlen((string) $request->getContent()) > self::MAX_BYTES) {
            return response()->json(['message' => 'Payload too large'], 413);
        }

        $orderId = self::orderId($request->input('result', $request->all()));

        if ($orderId === null) {
            Log::info('cashcow.event.unreadable', ['keys' => array_slice(array_keys($request->all()), 0, 10)]);

            return response()->json(['message' => 'Unreadable event'], 400);
        }

        Log::info('cashcow.event.received', ['order_id' => $orderId]);

        if (CashCowAvailability::enabled() && Cache::add('cashcow:event:order:'.$orderId, 1, now()->addMinutes(10))) {
            LocateCashCowOrderJob::dispatch($orderId)->delay(now()->addSeconds(5));
        }

        return response()->json(['ok' => true]);
    }

    private static function orderId(mixed $result): ?int
    {
        if (is_string($result)) {
            $result = CashCowObjectLiteral::parse($result);
        }

        if (! is_array($result)) {
            return null;
        }

        $id = filter_var($result['Id'] ?? $result['id'] ?? $result['order_id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);

        return $id === false ? null : $id;
    }
}
