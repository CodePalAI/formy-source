<?php

namespace App\Http\Middleware\Fireberry;

use App\Http\Middleware\Fireberry\FireberryCors;
use App\Models\Fireberry\FireberryIdentity;
use App\Service\Fireberry\Auth\FireberrySessionTokens;
use App\Service\Fireberry\FireberryAvailability;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Admits a component request by its access token.
 *
 * The identity and its connection ride on the request as the
 * `fireberry_identity` and `fireberry_connection` attributes. Nothing here
 * signs a Formy user in: a session authorises Fireberry-scoped actions on the
 * connection's workspace and nothing else.
 */
class AuthenticateFireberrySession
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! FireberryAvailability::enabled()) {
            return response()->json([
                'message' => trans('fireberry.errors.unavailable'),
                'code' => 'fireberry.unavailable',
            ], 503);
        }

        if ($request->headers->get(FireberryCors::MARKER_HEADER) !== '1') {
            return response()->json([
                'message' => trans('fireberry.errors.session_expired'),
                'code' => 'fireberry.session_expired',
            ], 401);
        }

        $identity = FireberrySessionTokens::fromConfig()->resolve($request->header(FireberrySessionTokens::HEADER));

        if ($identity === null) {
            return response()->json([
                'message' => trans('fireberry.errors.session_expired'),
                'code' => 'fireberry.session_expired',
            ], 401);
        }

        if (! FireberryAvailability::orgAllowed($identity->connection->external_org_id)) {
            return response()->json([
                'message' => trans('fireberry.errors.org_not_allowed'),
                'code' => 'fireberry.org_not_allowed',
            ], 403);
        }

        if ($identity->status === FireberryIdentity::STATUS_PENDING) {
            return response()->json([
                'message' => trans('fireberry.errors.pending_approval', [
                    'owner' => (string) ($identity->connection->installed_by_name ?? ''),
                ]),
                'code' => 'fireberry.pending_approval',
            ], 403);
        }

        $request->attributes->set('fireberry_identity', $identity);
        $request->attributes->set('fireberry_connection', $identity->connection);

        if ($identity->last_seen_at === null || $identity->last_seen_at->diffInMinutes(now()) >= 10) {
            FireberryIdentity::query()->whereKey($identity->id)->update(['last_seen_at' => now()]);
        }

        return $next($request);
    }
}
