<?php

use App\Http\Controllers\Auth\OAuthController;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Symfony\Component\Process\Process;

beforeEach(function () {
    $this->mcpBootDirectory = storage_path('framework/testing/mcp-boot-' . Str::uuid());
    File::ensureDirectoryExists($this->mcpBootDirectory . '/views');
    $this->mcpBootEnvironment = [
        'APP_BASE_PATH' => base_path(),
        'APP_ENV' => 'testing',
        'APP_KEY' => 'base64:' . base64_encode(str_repeat('f', 32)),
        'APP_DEBUG' => 'false',
        'APP_URL' => 'https://formy-qualification.example.test',
        'FRONT_URL' => 'https://formy-qualification.example.test',
        'DB_CONNECTION' => 'sqlite',
        'DB_DATABASE' => ':memory:',
        'DATABASE_URL' => '',
        'CACHE_STORE' => 'array',
        'SESSION_DRIVER' => 'array',
        'LOG_CHANNEL' => '"null"',
        'FORMY_ACTOR_PROVIDER' => 'auth',
        'FORMY_MCP_ENABLED' => 'false',
        'FORMY_MCP_OAUTH_ENABLED' => 'false',
        'FORMY_MCP_OAUTH_REGISTRATION_ENABLED' => 'false',
        'APP_CONFIG_CACHE' => $this->mcpBootDirectory . '/config.php',
        'APP_ROUTES_CACHE' => $this->mcpBootDirectory . '/routes.php',
        'APP_PACKAGES_CACHE' => $this->mcpBootDirectory . '/packages.php',
        'APP_SERVICES_CACHE' => $this->mcpBootDirectory . '/services.php',
        'APP_EVENTS_CACHE' => $this->mcpBootDirectory . '/events.php',
        'VIEW_COMPILED_PATH' => $this->mcpBootDirectory . '/views',
    ];
});

afterEach(function () {
    File::deleteDirectory($this->mcpBootDirectory);
});

function inspectMcpBoot(string $mode = 'normal'): array
{
    $process = new Process(
        [PHP_BINARY, 'tests/Mcp/Fixtures/inspect-boot.php', $mode],
        base_path(),
        $mode === 'enabled' ? managedMcpBootEnvironment() : test()->mcpBootEnvironment
    );
    $process->mustRun();

    return json_decode($process->getOutput(), true, flags: JSON_THROW_ON_ERROR);
}

function managedMcpBootEnvironment(): array
{
    return [
        ...test()->mcpBootEnvironment,
        'FORMY_MCP_CLIENT_PROFILES' => '[]',
        'FORMY_MCP_CLIENT_CACHE_STORE' => 'database',
    ];
}

function assertMcpBootRoutes(array $state, bool $resourceEnabled = false): void
{
    expect($state)->toMatchArray([
        'passport_loaded' => true,
        'passport_registers_routes' => false,
        'passport_routes' => [],
        'mcp_routes' => $resourceEnabled ? ['mcp'] : [],
        'mcp_servers' => [],
        'managed_clients_installed' => $resourceEnabled,
        'read_registry_bound' => false,
        'tool_handler_bound' => false,
        'cursor_codec_bound' => false,
        'oauth_callback' => OAuthController::class . '@callback',
        'api_driver' => 'jwt',
        'redirect_domains' => [],
        'custom_schemes' => [],
        'registration_enabled' => false,
    ]);
}

it('suppresses stock OAuth routes during a fresh process boot even if transport is requested', function (string $mode) {
    $state = inspectMcpBoot($mode);
    assertMcpBootRoutes($state, $mode === 'enabled');

    expect($state['enabled'])->toBe($mode === 'enabled')
        ->and($state['config_cached'])->toBeFalse()
        ->and($state['routes_cached'])->toBeFalse();
})->with(['normal', 'enabled']);

it('disables routes before registering Passport into an already booted application', function () {
    $state = inspectMcpBoot('late');
    assertMcpBootRoutes($state);

    expect($state['passport_absent_before_late_registration'])->toBeTrue();
});

it('does not treat an arbitrary truthy environment string as resource enablement', function () {
    $this->mcpBootEnvironment['FORMY_MCP_ENABLED'] = 'not-a-boolean';
    $state = inspectMcpBoot();
    assertMcpBootRoutes($state);
    expect($state['enabled'])->toBeFalse();
});

it('enables dynamic registration only for an explicit boolean environment value', function () {
    $this->mcpBootEnvironment['FORMY_MCP_OAUTH_REGISTRATION_ENABLED'] = 'true';

    expect(inspectMcpBoot()['registration_enabled'])->toBeTrue();

    $this->mcpBootEnvironment['FORMY_MCP_OAUTH_REGISTRATION_ENABLED'] = 'not-a-boolean';

    expect(inspectMcpBoot()['registration_enabled'])->toBeFalse();
});

it('preserves stock suppression and the explicit resource flag through isolated configuration and route caches', function (bool $enabled) {
    $this->mcpBootEnvironment['FORMY_MCP_ENABLED'] = $enabled ? 'true' : 'false';
    if ($enabled) {
        $this->mcpBootEnvironment = managedMcpBootEnvironment();
    }
    foreach (['config:cache', 'route:cache'] as $command) {
        (new Process([PHP_BINARY, 'artisan', $command, '--quiet'], base_path(), $this->mcpBootEnvironment))
            ->mustRun();
    }

    $state = inspectMcpBoot();
    assertMcpBootRoutes($state, $enabled);

    expect($state['config_cached'])->toBeTrue()
        ->and($state['routes_cached'])->toBeTrue()
        ->and($state['enabled'])->toBe($enabled);
})->with([false, true]);
