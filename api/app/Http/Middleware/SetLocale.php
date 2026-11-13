<?php

namespace App\Http\Middleware;

use Closure;

class SetLocale
{
    /**
     * Handle an incoming request.
     *
     * Formy: Hebrew-only product mode. Accept-Language is intentionally ignored
     * here so API responses (validation messages, mailables, notifications)
     * always render in Hebrew regardless of the caller's browser preferences.
     * The configured fallback locale (`app.fallback_locale`) is left untouched.
     *
     * @param  \Illuminate\Http\Request  $request
     * @return mixed
     */
    public function handle($request, Closure $next)
    {
        app()->setLocale(config('app.locale', 'he'));

        return $next($request);
    }
}
