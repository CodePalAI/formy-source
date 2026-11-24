<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

class JourneyPayloadLimit
{
    public function handle(Request $request, Closure $next)
    {
        if ($request->is('journey/*')) {
            // Run before global JSON normalization/validation so oversized DOMs are never traversed.
            if (strlen($request->getContent()) > 262144) {
                return response()->json(['message' => 'Journey payload too large.'], 413);
            }
            if (!$request->isJson() || ($request->header('Content-Encoding') && $request->header('Content-Encoding') !== 'identity')) {
                return response()->json(['message' => 'Unsupported journey payload.'], 415);
            }
        }

        return $next($request);
    }
}
