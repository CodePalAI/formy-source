<?php

namespace App\Http\Middleware;

use App\Service\Journey\JourneyActor;
use Closure;
use Illuminate\Http\Request;

class JourneyBoundary
{
    public function handle(Request $request, Closure $next)
    {
        abort_if($request->hasHeader('x-custom-domain'), 403);
        app(JourneyActor::class)->resolve($request);

        return $next($request);
    }
}
