<?php

namespace App\Service\Mcp\Http;

use Generator;
use GuzzleHttp\Psr7\UriResolver;
use Illuminate\Container\Container;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use LogicException;

final class McpRequestScope
{
    public const RESOURCE_PATH = 'mcp';

    public const RESOURCE_ROUTE = 'mcp.resource';

    private const ERROR_REFERENCE_ATTRIBUTE = 'formy.mcp.error_reference';

    public static function endpoint(Request $request): ?string
    {
        return self::endpointForPath($request->getPathInfo());
    }

    public static function isArtifact(Request $request): bool
    {
        foreach (self::pathCandidates($request->getPathInfo()) as $path) {
            if (self::reservedPath($path) === 'artifacts') {
                return true;
            }
        }

        return false;
    }

    public static function currentEndpoint(): ?string
    {
        $container = Container::getInstance();
        if (! $container->bound('request')) {
            return null;
        }

        $request = $container->make('request');

        return $request instanceof Request ? self::endpoint($request) : null;
    }

    public static function endpointForUrl(string $url): ?string
    {
        $path = parse_url($url, PHP_URL_PATH);

        return is_string($path) ? self::endpointForPath($path) : null;
    }

    public static function errorReference(Request $request): string
    {
        $reference = $request->attributes->get(self::ERROR_REFERENCE_ATTRIBUTE);
        if (! is_string($reference) || ! Str::isUuid($reference)) {
            $reference = (string) Str::uuid();
            $request->attributes->set(self::ERROR_REFERENCE_ATTRIBUTE, $reference);
        }

        return $reference;
    }

    private static function endpointForPath(string $path): ?string
    {
        foreach (self::pathCandidates($path) as $candidate) {
            $endpoint = self::reservedPath($candidate);
            if ($endpoint !== null) {
                return $endpoint === 'artifacts' ? 'control' : $endpoint;
            }
        }

        return null;
    }

    /** @return Generator<int, string> */
    private static function pathCandidates(string $path): Generator
    {
        $path = '/'.trim(strtolower(rawurldecode($path)), '/');
        yield $path;

        $normalized = preg_replace('#/+#', '/', $path);
        if ($normalized === null) {
            throw new LogicException('MCP path normalization failed.');
        }

        $normalized = UriResolver::removeDotSegments($normalized);
        if ($normalized !== $path) {
            yield $normalized;
        }
    }

    private static function reservedPath(string $path): ?string
    {
        $path = '/'.trim($path, '/');
        if (str_starts_with($path, '/api/')) {
            $path = '/'.ltrim(substr($path, 4), '/');
        }

        if ($path === '/'.self::RESOURCE_PATH) {
            return 'resource';
        }

        if (str_starts_with($path, '/'.self::RESOURCE_PATH.'/')) {
            return match (explode('/', $path)[2]) {
                'oauth' => 'oauth',
                'consent-requests' => 'consent',
                'connections' => 'connections',
                'artifacts' => 'artifacts',
                default => 'control',
            };
        }

        foreach (['oauth-authorization-server', 'oauth-protected-resource'] as $metadata) {
            $prefix = '/.well-known/'.$metadata;
            if ($path === $prefix || str_starts_with($path, $prefix.'/')) {
                return 'metadata';
            }
        }

        return null;
    }
}
