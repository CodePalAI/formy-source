<?php

use App\Models\Mcp\McpOAuthPolicyState;
use App\Providers\McpServiceProvider;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOAuthPolicy;
use App\Service\Mcp\Auth\McpOAuthPolicyLifecycle;
use App\Service\Mcp\Clients\McpCimdResolver;
use App\Service\Mcp\Clients\McpClientBootstrap;
use App\Service\Mcp\Clients\McpClientMetadataLimits;
use App\Service\Mcp\Clients\McpClientProfiles;
use Illuminate\Contracts\Cache\Factory;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestHelpers\McpCommittedDatabase;
use Tests\Helpers\McpOAuth;

uses(McpCommittedDatabase::class);

function configureManagedClientInstallation(): void
{
    config([
        'mcp.formy.clients.profiles' => [],
        'mcp.formy.clients.cache_store' => 'database',
    ]);
}

it('keeps default boot free of managed client and policy initialization', function () {
    $cache = Mockery::mock(Factory::class);
    $cache->shouldNotReceive('store');
    app()->instance(Factory::class, $cache);
    DB::connection()->beforeExecuting(static function (): void {
        throw new LogicException('Default managed client boot must not query or initialize policy state.');
    });
    app(McpClientBootstrap::class)->register();
    expect(app()->bound(McpClientProfiles::class))->toBeFalse()
        ->and(app()->bound(McpCimdResolver::class))->toBeFalse();
});

it('installs the real shared cache module before the first Auth constructor without publishing authority', function () {
    configureManagedClientInstallation();
    Http::preventStrayRequests();
    app(McpOAuthConfig::class);
    $profiles = app(McpClientProfiles::class);
    $limits = app(McpClientMetadataLimits::class);
    app(McpClientBootstrap::class)->register();
    expect(app(McpClientProfiles::class))->toBe($profiles)
        ->and(app(McpClientMetadataLimits::class))->toBe($limits)
        ->and(app()->bound(McpCimdResolver::class))->toBeTrue()
        ->and(McpOAuthPolicyState::query()->count())->toBe(0);
    expect(fn () => app(McpOAuthPolicy::class)->assertActive())->toThrow(McpOAuthException::class);
    Http::assertNothingSent();
});

it('keeps actual managed module registration free of authority reads and network effects', function () {
    configureManagedClientInstallation();
    Http::preventStrayRequests();
    DB::connection()->beforeExecuting(static function (): void {
        throw new LogicException('Managed module registration must not query customer or authority data.');
    });
    app(McpClientBootstrap::class)->register();
    expect(app(McpClientProfiles::class)->fingerprints())->toBe([])
        ->and(app()->bound(McpCimdResolver::class))->toBeTrue();
    Http::assertNothingSent();
});

it('rejects managed installation after an unconfigured Auth resolution instead of replacing its captured profiles', function () {
    app(McpOAuthConfig::class);
    configureManagedClientInstallation();
    expect(fn () => app(McpClientBootstrap::class)->register())->toThrow(LogicException::class)
        ->and(app()->bound(McpClientProfiles::class))->toBeFalse()
        ->and(app()->bound(McpCimdResolver::class))->toBeFalse();
});

it('rejects prebound or prematurely resolved profiles without overwriting them', function (bool $bound) {
    $profiles = new McpClientProfiles();
    if ($bound) {
        app()->instance(McpClientProfiles::class, $profiles);
    } else {
        app(McpClientProfiles::class);
    }
    configureManagedClientInstallation();
    expect(fn () => app(McpClientBootstrap::class)->register())->toThrow(LogicException::class)
        ->and(app()->bound(McpCimdResolver::class))->toBeFalse();
    if ($bound) {
        expect(app(McpClientProfiles::class))->toBe($profiles);
    }
})->with([true, false]);

it('rejects nonshared cache backends before installing any managed binding', function () {
    configureManagedClientInstallation();
    config(['mcp.formy.clients.cache_store' => 'array']);
    expect(fn () => app(McpClientBootstrap::class)->register())->toThrow(LogicException::class)
        ->and(app()->bound(McpClientProfiles::class))->toBeFalse()
        ->and(app()->bound(McpCimdResolver::class))->toBeFalse();
});

it('rejects configuration drift and canonical substitution at subsequent Auth resolution', function (string $change) {
    configureManagedClientInstallation();
    app(McpClientBootstrap::class)->register();
    match ($change) {
        'removed' => config(['mcp.formy.clients.profiles' => null]),
        'limits' => config(['mcp.formy.clients.metadata_limits.documentBytes' => 1024]),
        'cache' => config(['cache.prefix' => 'changed-managed-client-cache']),
        'binding' => app()->instance(McpClientProfiles::class, new McpClientProfiles()),
        'resolver' => app()->offsetUnset(McpCimdResolver::class),
    };
    expect(fn () => app(McpOAuthConfig::class))->toThrow(LogicException::class);
})->with(['removed', 'limits', 'cache', 'binding', 'resolver']);

it('preflights late cache construction changes without installing or overwriting managed profiles', function (string $change) {
    configureManagedClientInstallation();
    $cache = app(Factory::class)->store('database');
    $replacement = new McpClientProfiles();
    $factory = Mockery::mock(Factory::class);
    $factory->shouldReceive('store')->once()->with('database')->andReturnUsing(function () use ($change, $cache, $replacement) {
        match ($change) {
            'configuration' => config(['cache.prefix' => 'late-managed-client-cache']),
            'profile' => app()->instance(McpClientProfiles::class, $replacement),
            'auth' => app(McpOAuthConfig::class),
            'transaction' => DB::beginTransaction(),
        };

        return $cache;
    });
    app()->instance(Factory::class, $factory);
    try {
        expect(fn () => app(McpClientBootstrap::class)->register())->toThrow(LogicException::class)
            ->and(app(McpClientBootstrap::class)->installed())->toBeFalse()
            ->and(app()->bound(McpCimdResolver::class))->toBeFalse();
        if ($change === 'profile') {
            expect(app(McpClientProfiles::class))->toBe($replacement);
        } else {
            expect(app()->bound(McpClientProfiles::class))->toBeFalse();
        }
    } finally {
        if (DB::transactionLevel() > 0) {
            DB::rollBack();
        }
    }
})->with(['configuration', 'profile', 'auth', 'transaction']);

it('refuses issuer policy commands before an explicit managed module installation', function () {
    config(McpOAuth::configuration());
    expect(Artisan::call('mcp:oauth-policy', ['action' => 'initialize-empty']))->toBe(1)
        ->and(Artisan::output())->toContain('Configure explicit managed client profiles')
        ->and(McpOAuthPolicyState::query()->count())->toBe(0);
});

it('publishes an explicitly empty selection only through the real operator command', function () {
    config(McpOAuth::configuration());
    configureManagedClientInstallation();
    expect(McpOAuthPolicyState::query()->count())->toBe(0)
        ->and(Artisan::call('mcp:oauth-policy', ['action' => 'initialize-empty']))->toBe(0)
        ->and(McpOAuthPolicyState::query()->sole()->profile_fingerprints)->toBe([])
        ->and(McpOAuthPolicyState::query()->sole()->phase)->toBe('active');
});

it('requires outermost installed operator transitions without changing exposure or native capability settings', function () {
    McpOAuth::configureManaged();
    $settings = [
        'mcp.formy.enabled', 'mcp.formy.oauth.enabled', 'mcp.formy.artifacts.enabled',
        'mcp.formy.operations.admission_enabled', 'native-entitlements.authority_generation',
    ];
    $before = array_map(config(...), $settings);
    expect(fn () => DB::transaction(fn () => app(McpOAuthPolicyLifecycle::class)->quiesce()))->toThrow(LogicException::class);
    $this->artisan('mcp:oauth-policy', ['action' => 'quiesce'])->assertSuccessful();
    $this->artisan('mcp:oauth-policy', ['action' => 'publish-profiles'])->assertSuccessful();
    $this->artisan('mcp:oauth-policy', ['action' => 'activate'])->assertSuccessful();
    expect(array_map(config(...), $settings))->toBe($before);
});

it('requires explicit client installation for public routes and retained operation modules', function (string $surface) {
    config([$surface => str_ends_with($surface, '.modules') ? ['draft_authoring'] : true]);
    expect(fn () => (new McpServiceProvider(app()))->boot())->toThrow(LogicException::class)
        ->and(app()->bound(McpClientProfiles::class))->toBeFalse();
})->with([
    'mcp.formy.oauth.enabled', 'mcp.formy.enabled', 'mcp.formy.artifacts.enabled', 'mcp.formy.operations.modules',
]);

it('does not let truthy OAuth flags mount public routes without managed installation', function (mixed $flag) {
    config(['mcp.formy.oauth.enabled' => $flag]);
    expect(fn () => (new McpServiceProvider(app()))->boot())->toThrow(LogicException::class)
        ->and(app()->bound(McpClientProfiles::class))->toBeFalse();
})->with([1, '1', 'true']);
