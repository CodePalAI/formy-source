<?php

use App\Providers\McpServiceProvider;
use App\Service\Mcp\Clients\McpClientBootstrap;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Transport\McpToolCallHandler;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Foundation\Bootstrap\RegisterProviders;
use Illuminate\Support\Facades\Route;
use Laravel\Mcp\Server\Registrar;
use Laravel\Passport\Passport;
use Laravel\Passport\PassportServiceProvider;

require dirname(__DIR__, 3) . '/vendor/autoload.php';

$app = require dirname(__DIR__, 3) . '/bootstrap/app.php';
$mode = $argv[1] ?? 'normal';

$app->beforeBootstrapping(RegisterProviders::class, function ($app) use ($mode): void {
    if ($mode === 'late') {
        $app['config']->set('app.providers', array_values(array_filter(
            $app['config']->get('app.providers'),
            fn (string $provider): bool => $provider !== McpServiceProvider::class
        )));
    }

    if ($mode === 'enabled') {
        $app['config']->set('mcp.formy.enabled', true);
    }
});

$app->make(Kernel::class)->bootstrap();
$passportWasAbsentBeforeLateRegistration = $app->getProvider(PassportServiceProvider::class) === null;

if ($mode === 'late') {
    $app->register(McpServiceProvider::class);
}

$passportRoutes = [];
$mcpRoutes = [];

foreach (Route::getRoutes() as $route) {
    if (str_starts_with($route->getName() ?? '', 'passport.')) {
        $passportRoutes[] = $route->uri();
    }

    if (str_starts_with($route->getName() ?? '', 'mcp.') || $route->uri() === 'mcp') {
        $mcpRoutes[] = $route->uri();
    }
}

echo json_encode([
    'passport_loaded' => $app->getProvider(PassportServiceProvider::class) !== null,
    'passport_absent_before_late_registration' => $passportWasAbsentBeforeLateRegistration,
    'passport_registers_routes' => Passport::$registersRoutes,
    'passport_routes' => $passportRoutes,
    'mcp_routes' => $mcpRoutes,
    'mcp_servers' => $app->make(Registrar::class)->servers(),
    'managed_clients_installed' => $app->make(McpClientBootstrap::class)->installed(),
    'read_registry_bound' => $app->bound(McpReadRegistry::class),
    'tool_handler_bound' => $app->bound(McpToolCallHandler::class),
    'cursor_codec_bound' => $app->bound(CursorCodec::class),
    'oauth_callback' => Route::getRoutes()->getByName('oauth.callback')?->getActionName(),
    'api_driver' => config('auth.guards.api.driver'),
    'redirect_domains' => config('mcp.redirect_domains'),
    'custom_schemes' => config('mcp.custom_schemes'),
    'enabled' => config('mcp.formy.enabled'),
    'registration_enabled' => config('mcp.formy.oauth.registration_enabled'),
    'config_cached' => $app->configurationIsCached(),
    'routes_cached' => $app->routesAreCached(),
], JSON_THROW_ON_ERROR);
