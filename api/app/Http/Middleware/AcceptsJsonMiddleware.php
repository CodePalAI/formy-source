<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

class AcceptsJsonMiddleware
{
    /**
     * Request attribute holding the client's original `Accept` header.
     */
    public const ORIGINAL_ACCEPT_ATTRIBUTE = 'formy.original_accept';

    /**
     * Handle an incoming request.
     *
     * @param  \Closure(\Illuminate\Http\Request): (\Illuminate\Http\Response|\Illuminate\Http\RedirectResponse)  $next
     * @return \Illuminate\Http\Response|\Illuminate\Http\RedirectResponse
     */
    public function handle(Request $request, Closure $next)
    {
        // A couple of routes (signed file / PDF downloads) are navigated to
        // directly by a browser, so the exception handler needs to know what
        // the client actually asked for before we force JSON on everything.
        $request->attributes->set(
            self::ORIGINAL_ACCEPT_ATTRIBUTE,
            $request->headers->get('Accept')
        );

        $request->headers->set('Accept', 'application/json');

        return $next($request);
    }

    /**
     * Whether a browser navigated here and asked for a page, before the
     * Accept header was forced: a signed link opened in a tab, not a fetch.
     */
    public static function navigatedTo(Request $request): bool
    {
        if ($request->ajax()) {
            return false;
        }

        $accept = $request->attributes->get(self::ORIGINAL_ACCEPT_ATTRIBUTE);

        return is_string($accept) && str_contains(strtolower($accept), 'text/html');
    }
}
