<?php

use App\Http\Controllers\Auth\OAuthController;
use App\Models\User;
use Composer\InstalledVersions;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;
use Laravel\Mcp\Enums\ProtocolVersion;
use Laravel\Mcp\Server\Http\Controllers\OAuthRegisterController;
use Laravel\Mcp\Server\Registrar;
use Laravel\Passport\ClientRepository;
use Laravel\Passport\Passport;
use Laravel\Passport\PassportServiceProvider;
use League\OAuth2\Server\AuthorizationServer;
use League\OAuth2\Server\ResourceServer;
use Tymon\JWTAuth\Contracts\JWTSubject;
use Tymon\JWTAuth\JWTGuard;

it('pins the qualified package graph without replacing existing auth or provider dependencies', function (string $package, string $version) {
    expect(InstalledVersions::getPrettyVersion($package))->toBe($version);
})->with([
    ['laravel/mcp', 'v1.0.0'],
    ['laravel/passport', 'v13.7.6'],
    ['league/oauth2-server', '9.4.1'],
    ['defuse/php-encryption', 'v2.4.0'],
    ['league/event', '3.0.3'],
    ['psr/http-server-handler', '1.0.2'],
    ['psr/http-server-middleware', '1.0.2'],
    ['laravel/framework', 'v12.70.2'],
    ['laravel/sanctum', 'v4.3.1'],
    ['google/apiclient', 'v2.19.2'],
    ['laravel/socialite', 'v5.27.0'],
    ['phpseclib/phpseclib', '3.0.58'],
]);

it('keeps the framework implementation distinct from the experimental PHP SDK', function () {
    expect(InstalledVersions::isInstalled('mcp/sdk'))->toBeFalse()
        ->and(config('mcp.formy.protocol.request_versions'))->toBe(ProtocolVersion::serverSupported())
        ->and(config('mcp.formy.protocol.initialize_versions'))->toBe(ProtocolVersion::initializeSupported());
});

it('registers Passport only through the route-suppressing Formy provider', function () {
    $composer = json_decode(file_get_contents(base_path('composer.json')), true, flags: JSON_THROW_ON_ERROR);

    expect($composer['require']['laravel/passport'])->toBe('^13.7.6')
        ->and($composer['extra']['laravel']['dont-discover'])->toContain('laravel/passport')
        ->and(Passport::$registersRoutes)->toBeFalse()
        ->and(app()->getProvider(PassportServiceProvider::class))->not->toBeNull()
        ->and(app()->bound(AuthorizationServer::class))->toBeTrue()
        ->and(app()->bound(ResourceServer::class))->toBeTrue()
        ->and(app(Registrar::class)->servers())->toBe([]);

    foreach (Route::getRoutes() as $route) {
        expect($route->getActionName())->not->toStartWith('Laravel\\Passport\\')
            ->and($route->getName() ?? '')->not->toStartWith('passport.')
            ->not->toStartWith('mcp.');
    }

    expect(Schema::hasTable('oauth_clients'))->toBeFalse()
        ->and(Schema::hasTable('oauth_access_tokens'))->toBeFalse();
});

it('leaves stock OAuth discovery and MCP endpoints absent even when the incomplete feature flag is set', function (string $method, string $uri) {
    config(['mcp.formy.enabled' => true, 'formy.actor_provider' => 'local']);

    $this->json($method, $uri)->assertNotFound();
})->with([
    ['POST', '/mcp'],
    ['GET', '/mcp'],
    ['DELETE', '/mcp'],
    ['POST', '/oauth/token'],
    ['POST', '/oauth/register'],
    ['GET', '/oauth/authorize'],
    ['GET', '/.well-known/oauth-protected-resource'],
    ['GET', '/.well-known/oauth-authorization-server'],
]);

it('preserves the existing provider OAuth routes rather than installing a competing issuer', function () {
    $routes = [
        'oauth.redirect' => ['oauth/connect/{provider}', 'redirect'],
        'oauth.callback' => ['oauth/{provider}/callback', 'callback'],
        'oauth.widget.callback' => ['oauth/widget-callback/{provider}', 'handleWidgetCallback'],
    ];

    foreach ($routes as $name => [$uri, $action]) {
        $route = Route::getRoutes()->getByName($name);

        expect($route)->not->toBeNull()
            ->and($route->uri())->toBe($uri)
            ->and($route->methods())->toBe(['POST'])
            ->and($route->getActionName())->toBe(OAuthController::class . '@' . $action)
            ->and($route->gatherMiddleware())->toContain('throttle:formy.oauth');
    }
});

it('does not replace JWT, auth:api, Sanctum token traits or PAT route admission', function () {
    $traits = class_uses_recursive(User::class);

    expect(config('auth.defaults.guard'))->toBe('api')
        ->and(config('auth.guards.api.driver'))->toBe('jwt')
        ->and(config('auth.providers.users.model'))->toBe(User::class)
        ->and(auth('api'))->toBeInstanceOf(JWTGuard::class)
        ->and(is_subclass_of(User::class, JWTSubject::class))->toBeTrue()
        ->and($traits)->toContain(Laravel\Sanctum\HasApiTokens::class)
        ->not->toContain(Laravel\Passport\HasApiTokens::class)
        ->and(array_keys(config('sanctum-routes.abilities')))->not->toContain('mcp', 'tests.mcp')
        ->and(config('mcp.formy.enabled'))->toBeFalse()
        ->and(config('mcp.formy.resource_url'))->toBeNull()
        ->and(config('mcp.authorization_server'))->toBeNull();
});

it('denies every stock registration redirect with empty allowlists before creating a client', function (string $redirect) {
    expect(config('mcp.redirect_domains'))->toBe([])
        ->and(config('mcp.custom_schemes'))->toBe([]);

    $this->mock(ClientRepository::class)
        ->shouldNotReceive('createAuthorizationCodeGrantClient');
    $request = Request::create('/not-a-registered-route', 'POST', [
        'client_name' => 'Synthetic qualification client',
        'redirect_uris' => [$redirect],
    ]);

    $response = app(OAuthRegisterController::class)($request);

    expect($response->getStatusCode())->toBe(400)
        ->and($response->getData(true)['error'])->toBe('invalid_redirect_uri');
})->with([
    'https://client.example.test/callback',
    'http://client.example.test/callback',
    'http://127.0.0.1:4000/callback',
    'http://localhost:4000/callback',
    'http://[::1]:4000/callback',
    'vscode://publisher.extension/callback',
    'cursor://publisher.extension/callback',
    'claude://oauth/callback',
    'https://user:password@client.example.test/callback',
    '//client.example.test/callback',
]);

it('retains the supported Passport extension points without enabling unused grants', function () {
    foreach ([
        'ignoreRoutes',
        'useAccessTokenEntity',
        'useAuthCodeModel',
        'useClientModel',
        'useTokenModel',
        'useRefreshTokenModel',
        'useAuthorizationServerResponseType',
        'tokensCan',
        'tokensExpireIn',
        'refreshTokensExpireIn',
        'loadKeysFrom',
    ] as $method) {
        expect((new ReflectionMethod(Passport::class, $method))->isPublic())->toBeTrue();
    }

    expect((new ReflectionMethod(PassportServiceProvider::class, 'buildAuthCodeGrant'))->isProtected())->toBeTrue()
        ->and((new ReflectionMethod(ClientRepository::class, 'createAuthorizationCodeGrantClient'))->isPublic())->toBeTrue()
        ->and(Passport::$passwordGrantEnabled)->toBeFalse()
        ->and(Passport::$implicitGrantEnabled)->toBeFalse();
});
