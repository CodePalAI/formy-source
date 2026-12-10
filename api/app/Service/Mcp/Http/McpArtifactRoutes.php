<?php

namespace App\Service\Mcp\Http;

use App\Http\Controllers\Mcp\McpArtifactDownloadController;
use App\Http\Middleware\Mcp\AuthenticateMcp;
use App\Http\Middleware\Mcp\McpArtifactHttpBoundary;
use App\Service\Mcp\Artifacts\McpArtifactAccess;
use App\Service\Mcp\Exports\ExportReadiness;
use App\Service\Mcp\Schemas\Scalars;
use Illuminate\Cache\RateLimiter;
use Illuminate\Contracts\Container\Container;
use Illuminate\Routing\Route;
use Illuminate\Routing\Router;
use LogicException;

final class McpArtifactRoutes
{
    public const PATH = '/mcp/artifacts/{artifact}/content';

    public const NAME = 'mcp.artifacts.content';

    public static function register(Container $app): Route
    {
        foreach ([McpArtifactAccess::class, ExportReadiness::class] as $component) {
            if (! $app->bound($component)) {
                throw new LogicException('Artifact HTTP registration requires the explicitly composed export module.');
            }
        }
        $router = $app->make(Router::class);
        if ($router->hasGroupStack()) {
            throw new LogicException('Artifact HTTP registration must not inherit a route group.');
        }
        foreach ($router->getRoutes() as $route) {
            if ($route->getName() === self::NAME || $route->uri() === ltrim(self::PATH, '/')) {
                throw new LogicException('Artifact HTTP retrieval is already registered.');
            }
        }
        $limiter = $app->make(RateLimiter::class);
        foreach (['mcp.resource-ip', 'mcp.resource'] as $name) {
            if ($limiter->limiter($name) === null) {
                throw new LogicException('Artifact HTTP registration requires the real MCP resource rate limiters.');
            }
        }

        $requirement = self::uuidRequirement();
        $route = $router->get(self::PATH, McpArtifactDownloadController::class)
            ->where('artifact', $requirement)
            ->name(self::NAME)
            ->middleware([
                McpArtifactHttpBoundary::class,
                'throttle:mcp.resource-ip',
                AuthenticateMcp::class,
                'throttle:mcp.resource',
            ]);
        $router->getRoutes()->refreshNameLookups();

        return $route;
    }

    private static function uuidRequirement(): string
    {
        $pattern = Scalars::uuid()->jsonSchema()['pattern'];
        $end = '$(?![\s\S])';
        if (! is_string($pattern) || ! str_starts_with($pattern, '^') || ! str_ends_with($pattern, $end)) {
            throw new LogicException('The canonical artifact UUID constraint cannot be embedded in a route.');
        }

        // Only whole-value anchors are removed; the canonical UUID constraint is unchanged.
        return substr($pattern, 1, -strlen($end));
    }
}
