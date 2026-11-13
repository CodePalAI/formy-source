<?php

namespace Tests\Helpers;

use App\Service\Mcp\Artifacts\McpArtifactAccess;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Exports\ExportReadiness;
use Illuminate\Cache\ArrayStore;
use Illuminate\Cache\RateLimiter;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Cache\Repository as CacheRepository;
use Illuminate\Config\Repository;
use Illuminate\Container\Container;
use Illuminate\Events\Dispatcher;
use Illuminate\Routing\Router;
use Illuminate\Support\Facades\Facade;
use Illuminate\Support\Facades\Route;
use LogicException;

final class McpContractSources
{
    public static function root(): string
    {
        return dirname(__DIR__, 3);
    }

    public static function registry(): OperationRegistry
    {
        return OperationRegistry::fromDirectory(self::root().'/api/resources/mcp');
    }

    public static function artifactRouteContainer(): Container
    {
        $app = new Container();
        $app->instance(Router::class, new Router(new Dispatcher($app), $app));
        $limiter = new RateLimiter(new CacheRepository(new ArrayStore()));
        foreach (['mcp.resource-ip', 'mcp.resource'] as $name) {
            $limiter->for($name, fn () => Limit::perMinute(1));
        }
        $app->instance(RateLimiter::class, $limiter);
        foreach ([McpArtifactAccess::class, ExportReadiness::class] as $component) {
            $app->bind($component, fn () => throw new LogicException('Route declaration must not resolve export services.'));
        }

        return $app;
    }

    /**
     * Register source definitions without booting Laravel providers, dispatching
     * a request, instantiating a controller or connecting to a database.
     *
     * @return list<array{signature: string, file: string, action: string, middleware: array}>
     */
    public static function routes(bool $selfHosted = true): array
    {
        $previousContainer = Container::getInstance();
        $previousApplication = Facade::getFacadeApplication();
        $previousRouter = Route::getFacadeRoot();
        $records = [];
        try {
            foreach (self::registry()->manifest()['route_files'] as $file) {
                $container = $file === 'api/routes/mcp-artifacts.php'
                    ? self::artifactRouteContainer()
                    : new Container();
                $container->instance('config', new Repository(['app' => ['self_hosted' => $selfHosted]]));
                $router = $container->bound(Router::class)
                    ? $container->make(Router::class)
                    : new Router(new Dispatcher($container), $container);
                $container->instance('router', $router);
                Container::setInstance($container);
                Facade::setFacadeApplication($container);
                Route::swap($router);
                require self::root().'/'.$file;
                foreach ($router->getRoutes() as $route) {
                    foreach (array_diff($route->methods(), ['HEAD']) as $method) {
                        $records[] = [
                            'signature' => $method.' '.$route->uri(),
                            'file' => $file,
                            'action' => $route->getActionName(),
                            'middleware' => $route->middleware(),
                        ];
                    }
                }
            }
        } finally {
            Route::clearResolvedInstance('router');
            Container::setInstance($previousContainer);
            Facade::setFacadeApplication($previousApplication);
            if ($previousRouter !== null) {
                Route::swap($previousRouter);
            }
        }

        return $records;
    }

    /** @return list<string> */
    public static function signatures(): array
    {
        $signatures = array_values(array_unique(array_column(self::routes(), 'signature')));
        sort($signatures);

        return $signatures;
    }
}
