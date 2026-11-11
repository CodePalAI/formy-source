<?php

namespace App\Http\Middleware\Mcp;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Runtime\McpResourceBootstrap;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final readonly class BootMcpResource
{
    public function __construct(private McpResourceBootstrap $bootstrap)
    {
    }

    public function handle(Request $request, Closure $next): Response
    {
        McpCredentialContext::fromRequest($request);
        $this->bootstrap->register();

        return $next($request);
    }
}
