<?php

namespace App\Http\Middleware;

use App\Service\AI\GuestAiAvailability;
use Closure;
use Illuminate\Http\Request;

/**
 * The gate in front of the guest converter's routes.
 *
 * Closed - not deployed, not ready, no provider or no CAPTCHA - the routes do
 * not exist as far as a caller can tell: 404. Open but stopped for the moment
 * - paused, or out of today's budget - they say so, with the reason the
 * widget shows.
 */
class EnsureGuestAiAvailable
{
    public function handle(Request $request, Closure $next)
    {
        $status = GuestAiAvailability::status();

        if ($status['enabled']) {
            return $next($request);
        }

        if (in_array($status['reason'], ['paused', 'budget_exhausted'], true)) {
            return response()->json([
                'message' => trans('messages.guest_ai.' . $status['reason']),
                'reason' => $status['reason'],
            ], 503);
        }

        abort(404);
    }
}
