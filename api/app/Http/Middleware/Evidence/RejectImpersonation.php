<?php

namespace App\Http\Middleware\Evidence;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * Keeps impersonated sessions out of the signing-service controls.
 *
 * Fails closed: a JWT session whose claims cannot be read is treated as
 * impersonated, because evidence controls act on everyone's records.
 */
class RejectImpersonation
{
    public function handle(Request $request, Closure $next)
    {
        $guard = Auth::guard('api');

        if (! $guard->check()) {
            return $next($request);
        }

        try {
            $payload = $guard->payload();
            $impersonating = (bool) $payload->get('impersonating')
                || (bool) $payload->get('admin_impersonating')
                || $payload->get('impersonator_id') !== null;
        } catch (\Throwable) {
            $impersonating = true;
        }

        if ($impersonating) {
            return response()->json(['code' => 'impersonation_not_allowed'], 403);
        }

        return $next($request);
    }
}
