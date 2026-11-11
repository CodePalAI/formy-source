<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Auth\Traits\ManagesJWT;
use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Tymon\JWTAuth\Exceptions\JWTException;

/**
 * Sliding session renewal.
 *
 * JWTs are stateless, so without this endpoint a session simply dies `jwt.ttl`
 * after login no matter how actively the app is used. The client renews past
 * half the token's lifetime (see `plugins/auth-token-refresh.client.js`), which
 * turns the fixed lifetime into an *inactivity* window: keep using Formy and you
 * stay signed in; disappear for longer than the TTL and you sign in again.
 */
class RefreshTokenController extends Controller
{
    use ManagesJWT;

    public function refresh(): JsonResponse
    {
        /** @var \Tymon\JWTAuth\JWTGuard $guard */
        $guard = auth('api');

        try {
            $user = $guard->user();
            // Read before minting: the remember-me intent lives in the outgoing
            // token so an extended session keeps extending.
            $remember = $user ? (bool) $guard->payload()->get('rmb') : false;
        } catch (JWTException $e) {
            // Reached with a Sanctum-authenticated request (auth.multi's second
            // guard), which has no JWT to renew.
            $user = null;
            $remember = false;
        }

        if (! $user instanceof User) {
            return response()->json(['message' => trans('messages.auth.unauthenticated')], 401);
        }

        if ($user->is_blocked) {
            return response()->json(['message' => trans('messages.middleware.account_blocked')], 403);
        }

        // The outgoing token is deliberately left un-blacklisted. Requests that
        // were already in flight when the refresh fired still carry it, and
        // invalidating it here would 401 them — which is precisely the
        // spurious-logout behaviour this endpoint exists to remove. It expires
        // on its own schedule instead.
        return response()->json($this->issueJwt($user, $remember));
    }
}
