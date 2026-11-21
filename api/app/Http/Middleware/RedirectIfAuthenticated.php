<?php

namespace App\Http\Middleware;

use App\Providers\RouteServiceProvider;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

class RedirectIfAuthenticated
{
    public const ERROR_CODE = 'already_authenticated';

    /**
     * Handle an incoming request.
     *
     * @param  string|null  ...$guards
     * @return mixed
     */
    public function handle(Request $request, Closure $next, ...$guards)
    {
        $guards = empty($guards) ? [null] : $guards;

        foreach ($guards as $guard) {
            if (Auth::guard($guard)->check()) {
                if ($request->expectsJson()) {
                    // `error_code` so the sign-in form can recognise this
                    // without string-matching a translated sentence. Reaching
                    // here means the caller holds a valid token and is asking
                    // for another one — the client's answer is to finish the
                    // navigation it owes the user, not to report an error they
                    // cannot act on.
                    return response()->json([
                        'error' => trans('messages.auth.already_authenticated'),
                        'error_code' => self::ERROR_CODE,
                    ], 400);
                } else {
                    return redirect(RouteServiceProvider::HOME);
                }
            }
        }

        return $next($request);
    }
}
