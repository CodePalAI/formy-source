<?php

namespace App\Http\Middleware\CashCow;

use App\Service\CashCow\CashCowSessionTokens;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Admits a request from the settings page CashCow frames, by its store session.
 *
 * The resolved store rides on the request as the `cashcow_store` attribute.
 * Nothing here signs a Formy user in: the session authorises CashCow-scoped
 * actions for one store, and the controllers behind it act on the store's
 * linked workspace and nothing else.
 */
class AuthenticateCashCowSession
{
    public function handle(Request $request, Closure $next): Response
    {
        $store = CashCowSessionTokens::fromConfig()->resolve($request->header(CashCowSessionTokens::HEADER));

        if ($store === null) {
            return response()->json([
                'message' => trans('messages.cashcow.errors.session_expired'),
                'code' => 'cashcow.session_expired',
            ], 401);
        }

        $request->attributes->set('cashcow_store', $store);

        return $next($request);
    }
}
