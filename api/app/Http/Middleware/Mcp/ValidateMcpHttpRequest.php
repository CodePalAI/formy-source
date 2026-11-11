<?php

namespace App\Http\Middleware\Mcp;

use App\Service\Mcp\Transport\McpProtocolException;
use App\Service\Mcp\Transport\McpRequestContext;
use App\Service\Mcp\Transport\McpRequestValidator;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final readonly class ValidateMcpHttpRequest
{
    public function __construct(
        private McpRequestValidator $validator,
        private McpTransportPolicy $policy,
    ) {
    }

    public function handle(Request $request, Closure $next): Response
    {
        try {
            $context = $this->validator->validate($request);
            $request->attributes->set(McpRequestContext::ATTRIBUTE, $context);
            $response = $next($request);
        } catch (McpProtocolException $exception) {
            $response = $exception->response(in_array(
                $request->header('MCP-Protocol-Version'),
                $this->policy->legacyVersions,
                true
            ));
        }

        $response->headers->set('Cache-Control', 'private, no-store, max-age=0');
        $response->headers->set('Pragma', 'no-cache');
        $response->headers->set('Expires', '0');

        return $response;
    }
}
