<?php

namespace App\Http\Middleware;

use App\Service\Mcp\Http\McpRequestScope;
use Closure;
use Illuminate\Foundation\Http\Middleware\ConvertEmptyStringsToNull as Middleware;

class ConvertEmptyStringsToNull extends Middleware
{
    public function handle($request, Closure $next)
    {
        if (McpRequestScope::endpoint($request) !== null) {
            return $next($request);
        }

        return parent::handle($request, $next);
    }
}
