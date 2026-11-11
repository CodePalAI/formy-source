<?php

namespace App\Http\Middleware\Mcp;

use App\Service\Mcp\Http\McpArtifactHttpException;
use App\Service\Mcp\Http\McpArtifactRequest;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Closure;
use Illuminate\Http\Request;
use LogicException;
use Symfony\Component\HttpFoundation\Response;

final class McpArtifactHttpBoundary
{
    public const CAPTURE_ATTRIBUTE = 'formy.mcp.artifact_capture';

    public function __construct(private readonly McpTransportPolicy $policy)
    {
    }

    public static function capture(Request $request): void
    {
        if ($request->attributes->has(self::CAPTURE_ATTRIBUTE)) {
            throw new McpArtifactHttpException(503);
        }
        $capture = McpArtifactRequest::capture($request);
        if ($capture->origin !== null && ! app(McpTransportPolicy::class)->allowsOrigin($capture->origin)) {
            throw new McpArtifactHttpException(403);
        }
        $request->attributes->set(self::CAPTURE_ATTRIBUTE, $capture);
    }

    public function handle(Request $request, Closure $next): Response
    {
        $capture = $request->attributes->get(self::CAPTURE_ATTRIBUTE);
        if (! $capture instanceof McpArtifactRequest) {
            throw new McpArtifactHttpException(503);
        }
        $capture->assertCurrent($request);
        if ($capture->origin !== null && ! $this->policy->allowsOrigin($capture->origin)) {
            throw new McpArtifactHttpException(403);
        }
        $response = $next($request);
        if ($response->isRedirection() || $response->getStatusCode() === 206) {
            throw new LogicException('Artifact retrieval must not redirect or return a partial representation.');
        }
        if ($response->isSuccessful()) {
            $type = $response->headers->get('Content-Type');
            if ($response->getStatusCode() !== 200 || ! in_array($type, [
                'text/csv; charset=UTF-8', 'application/json; charset=UTF-8',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            ], true)) {
                throw new LogicException('Artifact retrieval returned an unsupported representation.');
            }
            if (! $capture->accepts($type)) {
                throw new McpArtifactHttpException(406);
            }
        }

        return self::secure($response);
    }

    public static function secure(Response $response): Response
    {
        foreach (array_keys($response->headers->all()) as $name) {
            if (in_array(strtolower($name), ['etag', 'last-modified', 'content-range', 'location', 'x-sendfile', 'x-accel-redirect'], true)
                || str_starts_with(strtolower($name), 'access-control-')) {
                $response->headers->remove($name);
            }
        }
        $response->headers->set('Cache-Control', 'private, no-store, max-age=0');
        $response->headers->set('Pragma', 'no-cache');
        $response->headers->set('Expires', '0');
        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('Content-Security-Policy', "sandbox; default-src 'none'");
        $response->headers->set('Referrer-Policy', 'no-referrer');
        $response->headers->set('Accept-Ranges', 'none');
        if ($response->getStatusCode() === 405) {
            $response->headers->set('Allow', 'GET');
        }

        return $response;
    }
}
