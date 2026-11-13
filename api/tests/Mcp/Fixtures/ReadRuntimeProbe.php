<?php

namespace Tests\Mcp\Fixtures;

use Closure;
use Illuminate\Http\Request;

final readonly class ReadRuntimeProbe
{
    public function __construct(private Closure $probe)
    {
    }

    public function handle(Request $request, Closure $next): mixed
    {
        ($this->probe)($request);

        return $next($request);
    }
}
