<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

class IsNotSubscribed
{
    /**
     * Handle an incoming request.
     *
     * @return mixed
     */
    public function handle(Request $request, Closure $next)
    {
        if ($request->user() && $request->user()->is_subscribed) {
            // This user is a paying customer...
            if ($request->expectsJson()) {
                return response([
                    'message' => __('messages.middleware.already_subscribed'),
                    'type' => 'error',
                ], 401);
            }

            return redirect('billing');
        }

        return $next($request);
    }
}
