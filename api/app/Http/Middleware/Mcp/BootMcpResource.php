<?php

namespace App\Http\Middleware\Mcp;

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Runtime\McpOperationBootstrap;
use App\Service\Mcp\Runtime\McpResourceBootstrap;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final readonly class BootMcpResource
{
    public function __construct(private McpOperationBootstrap $operations, private McpResourceBootstrap $bootstrap)
    {
    }

    public function handle(Request $request, Closure $next): Response
    {
        McpCredentialContext::fromRequest($request);
        // Assembled here, after AuthenticateMcp, rather than at boot: rejected requests skip it
        // (McpServiceProvider::installsOperations). Idempotent where boot already installed.
        $this->operations->register();
        $this->bootstrap->register();

        return $next($request);
    }
}
