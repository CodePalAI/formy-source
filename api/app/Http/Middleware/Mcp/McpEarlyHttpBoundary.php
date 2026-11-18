<?php

namespace App\Http\Middleware\Mcp;

use App\Service\Mcp\Http\McpArtifactHttpException;
use App\Service\Mcp\Http\McpArtifactRoutes;
use App\Service\Mcp\Http\McpExceptionBoundary;
use App\Service\Mcp\Http\McpRequestBudget;
use App\Service\Mcp\Http\McpRequestScope;
use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use InvalidArgumentException;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

final class McpEarlyHttpBoundary
{
    private const CORS_HEADERS = [
        'accept',
        'authorization',
        'content-type',
        'mcp-protocol-version',
        'mcp-method',
        'mcp-name',
    ];

    public function __construct(private readonly McpRequestBudget $budget)
    {
    }

    public function handle(Request $request, Closure $next): Response
    {
        $endpoint = McpRequestScope::endpoint($request);
        if ($endpoint === null) {
            return $next($request);
        }

        if (McpRequestScope::isArtifact($request)) {
            McpArtifactHttpBoundary::capture($request);
            $enabled = config('mcp.formy.artifacts.enabled', false);
            if (! is_bool($enabled)) {
                throw new McpArtifactHttpException(503);
            }
            $route = Route::getRoutes()->getByName(McpArtifactRoutes::NAME);
            if (! $enabled || $route === null || ! $route->matches($request)) {
                throw new McpArtifactHttpException(404);
            }

            return McpArtifactHttpBoundary::secure($next($request));
        }

        if ($endpoint === 'resource') {
            if (config('mcp.formy.enabled') !== true || ! Route::has(McpRequestScope::RESOURCE_ROUTE)) {
                return McpExceptionBoundary::response($request, new NotFoundHttpException());
            }

            $policy = app(McpTransportPolicy::class);
            $limits = app(McpTransportLimits::class);
            if ($limits->maxBodyBytes > 262144) {
                throw new InvalidArgumentException('MCP resource limit exceeds the ingress ceiling.');
            }
            $this->budget->validate($request, $limits->maxBodyBytes, $limits->maxJsonDepth, validateJson: false);
            $origin = $request->header('Origin');
            if ($origin !== null && ! $policy->allowsOrigin($origin)) {
                throw new HttpException(403, 'Origin is not allowed.');
            }

            if ($request->isMethod('OPTIONS')) {
                if ($origin === null || $request->header('Access-Control-Request-Method') !== 'POST') {
                    throw new HttpException(400, 'Invalid MCP preflight.');
                }
                $headers = $request->header('Access-Control-Request-Headers', '');
                if ($headers !== '') {
                    foreach (explode(',', strtolower($headers)) as $header) {
                        if (! in_array(trim($header), self::CORS_HEADERS, true)) {
                            throw new HttpException(403, 'Unsupported MCP request header.');
                        }
                    }
                }

                return $this->resourceCors(new Response('', 204), $origin, true);
            }

            return $this->resourceCors(
                app(ValidateMcpHttpRequest::class)->handle($request, $next),
                $origin,
            );
        }

        $maxBytes = config('mcp.formy.oauth.request_bytes', 32768);
        $jsonDepth = config('mcp.formy.oauth.json_depth', 32);
        if (! is_int($maxBytes) || $maxBytes < 1 || $maxBytes > 65536 || ! is_int($jsonDepth) || $jsonDepth < 2 || $jsonDepth > 64) {
            throw new InvalidArgumentException('MCP control request limits are invalid.');
        }
        $this->budget->validate($request, $maxBytes, $jsonDepth);

        return $this->noStore($next($request));
    }

    private function resourceCors(Response $response, ?string $origin, bool $preflight = false): Response
    {
        foreach (array_keys($response->headers->all()) as $name) {
            if (str_starts_with(strtolower($name), 'access-control-')) {
                $response->headers->remove($name);
            }
        }

        $response->setVary('Origin', false);
        if ($origin !== null) {
            $response->headers->set('Access-Control-Allow-Origin', $origin);
            $response->headers->set('Access-Control-Expose-Headers', 'WWW-Authenticate, Retry-After, MCP-Protocol-Version');
        }
        if ($preflight) {
            $response->headers->set('Access-Control-Allow-Methods', 'POST');
            $response->headers->set('Access-Control-Allow-Headers', implode(', ', self::CORS_HEADERS));
        }

        return $this->noStore($response);
    }

    private function noStore(Response $response): Response
    {
        $response->headers->set('Cache-Control', 'private, no-store, max-age=0');
        $response->headers->set('Pragma', 'no-cache');
        $response->headers->set('Expires', '0');

        return $response;
    }
}
