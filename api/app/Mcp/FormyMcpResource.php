<?php

namespace App\Mcp;

use App\Mcp\Servers\FormyMcpServer;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Http\McpRequestScope;
use App\Service\Mcp\Runtime\FormyMcpHttpTransport;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Transport\McpRequestContext;
use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

final readonly class FormyMcpResource
{
    public function __construct(
        private McpCredentialValidator $credentials,
        private McpTransportPolicy $policy,
        private McpTransportLimits $transportLimits,
        private McpRuntimeLimits $runtimeLimits,
    ) {
    }

    public function __invoke(Request $request): Response|StreamedResponse
    {
        abort_unless(config('mcp.formy.enabled') === true && $request->route()?->getName() === McpRequestScope::RESOURCE_ROUTE, 404);
        McpRequestContext::fromRequest($request);
        $this->credentials->revalidate(McpCredentialContext::fromRequest($request));

        $transport = new FormyMcpHttpTransport($request, $this->runtimeLimits);
        $server = new FormyMcpServer($transport, $request, $this->policy, $this->transportLimits);
        $server->start();

        return $transport->run();
    }
}
