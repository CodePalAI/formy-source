<?php

namespace App\Http\Middleware;

use App\Service\Auth\UserAgentFingerprint;
use App\Service\Mcp\Http\McpRequestScope;
use Closure;
use Illuminate\Http\Request;
use Tymon\JWTAuth\Exceptions\JWTException;
use Tymon\JWTAuth\Facades\JWTAuth;

class AuthenticateJWT
{
    public const API_SERVER_SECRET_HEADER_NAME = 'x-api-secret';

    /**
     * The `code` of the one 401 that refuses a request without ending the
     * session: the browser does not match the token's fingerprint. The client
     * keeps the token and the user for it, and says so in that tab; every
     * other 401 (a token expired, invalid or missing) has no code, and ends
     * the session as before.
     *
     * The client retries a respondent's refused request once without its
     * token (an answer, an upload, a signer's code, a payment). That is safe
     * only because this middleware is global (`Kernel::$middleware`): it
     * refuses before the router, so no route middleware, throttle or
     * controller has run. Keep it there (pinned by AuthenticateJWTTest).
     */
    public const INVALID_ORIGIN_USER_AGENT = 'invalid_origin_user_agent';

    /**
     * Verifies the JWT token and validates the User Agent.
     * Invalidates token otherwise.
     */
    public function handle(Request $request, Closure $next)
    {
        if (McpRequestScope::isArtifact($request) || McpRequestScope::endpoint($request) === 'resource') {
            return $next($request);
        }

        // If skipping JWT client fingerprint validation is enabled in config, skip the rest
        if (config('app.jwt_skip_ip_ua_validation')) {
            return $next($request);
        }

        // Parse JWT Payload
        try {
            $payload = JWTAuth::parseToken()->getPayload();
        } catch (JWTException $e) {
            return $next($request);
        }

        // Validate User Agent
        if ($payload) {
            if ($frontApiSecret = $request->header(self::API_SERVER_SECRET_HEADER_NAME)) {
                // If it's a trusted SSR request, skip the rest
                if ($frontApiSecret === config('app.front_api_secret')) {
                    return $next($request);
                }
            }

            // If it's impersonating, skip the rest
            if ($payload->get('impersonating')) {
                return $next($request);
            }

            $error = null;
            if (! UserAgentFingerprint::matches($request->userAgent(), $payload->get('ua'))) {
                $error = trans('messages.auth.invalid_origin_user_agent');
            }

            if ($error) {
                // Deliberately *not* `auth()->invalidate()`: blacklisting the
                // token makes a fingerprint mismatch permanent, so a single
                // false positive destroys the session for good. Rejecting the
                // request is enough — the token still expires on its own, and a
                // genuinely stolen token gains nothing from being replayed here.
                // Its code tells the client this request only was refused.
                return response()->json([
                    'message' => $error,
                    'code' => self::INVALID_ORIGIN_USER_AGENT,
                ], 401);
            }
        }

        return $next($request);
    }
}
