<?php

use App\Http\Controllers\Mcp\McpArtifactDownloadController;
use App\Http\Middleware\Mcp\AuthenticateMcp;
use App\Http\Middleware\Mcp\McpArtifactHttpBoundary;
use App\Service\Mcp\Artifacts\McpArtifactAccess;
use App\Service\Mcp\Exports\ExportReadiness;
use App\Service\Mcp\Http\McpArtifactRoutes;
use App\Service\Mcp\Schemas\Scalars;
use Illuminate\Cache\ArrayStore;
use Illuminate\Cache\RateLimiter;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Cache\Repository;
use Illuminate\Http\Request;
use Illuminate\Routing\Router;
use Tests\Helpers\McpContractSources;

it('declares only the reserved root controller route and genuine middleware names without resolving artifact services', function () {
    $app = McpContractSources::artifactRouteContainer();
    $route = McpArtifactRoutes::register($app);

    expect($route->getName())->toBe('mcp.artifacts.content')
        ->and($route->uri())->toBe('mcp/artifacts/{artifact}/content')
        ->and($route->getAction('uses'))->toBe(McpArtifactDownloadController::class.'@__invoke')
        ->and($route->methods())->toBe(['GET', 'HEAD'])
        ->and($route->middleware())->toBe([
            McpArtifactHttpBoundary::class,
            'throttle:mcp.resource-ip',
            AuthenticateMcp::class,
            'throttle:mcp.resource',
        ])
        ->and($route->wheres['artifact'])->toBe(substr(Scalars::uuid()->jsonSchema()['pattern'], 1, -strlen('$(?![\s\S])')))
        ->and(count($app->make(Router::class)->getRoutes()))->toBe(1);
});

it('does not register when explicit export bindings are missing', function (string $component) {
    $app = McpContractSources::artifactRouteContainer();
    $app->offsetUnset($component);

    expect(fn () => McpArtifactRoutes::register($app))->toThrow(LogicException::class)
        ->and(count($app->make(Router::class)->getRoutes()))->toBe(0);
})->with([McpArtifactAccess::class, ExportReadiness::class]);

it('does not register when named real resource limiter composition is absent', function (string $missing) {
    $app = McpContractSources::artifactRouteContainer();
    $limiter = new RateLimiter(new Repository(new ArrayStore()));
    foreach (['mcp.resource-ip', 'mcp.resource'] as $name) {
        if ($name !== $missing) {
            $limiter->for($name, fn () => Limit::perMinute(1));
        }
    }
    $app->instance(RateLimiter::class, $limiter);

    expect(fn () => McpArtifactRoutes::register($app))->toThrow(LogicException::class)
        ->and(count($app->make(Router::class)->getRoutes()))->toBe(0);
})->with(['mcp.resource-ip', 'mcp.resource']);

it('rejects duplicate route names or paths regardless of name lookup refresh', function (string $kind) {
    $app = McpContractSources::artifactRouteContainer();
    $router = $app->make(Router::class);
    if ($kind === 'helper') {
        McpArtifactRoutes::register($app);
    } elseif ($kind === 'path') {
        $router->get(McpArtifactRoutes::PATH, fn () => null);
    } else {
        $router->get('/unrelated-test-only', fn () => null)->name(McpArtifactRoutes::NAME);
    }

    expect(fn () => McpArtifactRoutes::register($app))->toThrow(LogicException::class)
        ->and(count($router->getRoutes()))->toBe(1);
})->with(['helper', 'path', 'name']);

it('never inherits a browser session or API prefix group', function () {
    $app = McpContractSources::artifactRouteContainer();
    $router = $app->make(Router::class);
    expect(fn () => $router->group(['prefix' => 'api', 'middleware' => 'web'], fn () => McpArtifactRoutes::register($app)))
        ->toThrow(LogicException::class);
    expect(count($router->getRoutes()))->toBe(0);
});

it('uses the canonical lower-case UUID contract instead of admitting identifiers the domain validator rejects', function (string $id, bool $matches) {
    $app = McpContractSources::artifactRouteContainer();
    $route = McpArtifactRoutes::register($app);
    $request = Request::create('/mcp/artifacts/'.$id.'/content', 'GET');

    expect($route->matches($request))->toBe($matches);
})->with([
    ['00000000-0000-4000-8000-000000000001', true],
    ['abcdefab-abcd-4abc-8abc-abcdefabcdef', true],
    ['ABCDEFAB-ABCD-4ABC-8ABC-ABCDEFABCDEF', false],
    ['00000000-0000-0000-0000-000000000000', false],
    ['not-a-uuid', false],
    ['00000000-0000-4000-8000-000000000001/extra', false],
]);
