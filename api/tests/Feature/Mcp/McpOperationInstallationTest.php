<?php

use App\Mcp\Tools\OperationRecordTool;
use App\Providers\McpServiceProvider;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Cancellation\CancellationAdapter;
use App\Service\Mcp\Cancellation\CancellationPolicy;
use App\Service\Mcp\Cancellation\CancellationTool;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Exports\ExportComponents;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Runtime\McpOperationBootstrap;
use App\Service\Mcp\Runtime\McpApprovalContinuation;
use App\Service\Mcp\Runtime\McpOperationInstallation;
use App\Service\Mcp\Runtime\McpOperationToolRegistry;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Transport\McpToolCallHandler;
use Illuminate\Filesystem\Filesystem;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpReadRuntime;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->operationStorageRoot = storage_path('framework/testing/mcp-operation-installation-'.Str::uuid());
    Http::preventStrayRequests();
    Queue::fake();
});

afterEach(function () {
    Storage::forgetDisk('mcp-private');
    if (is_dir($this->operationStorageRoot)) {
        expect(is_link($this->operationStorageRoot))->toBeFalse();
        (new Filesystem())->deleteDirectory($this->operationStorageRoot);
    }
});

function configureProductionExportModule(): void
{
    config([
        'mcp.formy.operations.modules' => ['submission_exports'],
        'mcp.formy.operations.admission_enabled' => false,
        'mcp.formy.artifacts.disk' => 'mcp-private',
        'filesystems.disks.mcp-private.root' => test()->operationStorageRoot,
        'app.front_url' => 'https://formy.example.test',
        'mcp.formy.oauth.consent_url' => 'https://formy.example.test/settings/mcp/consent',
        'mcp.formy.clients.profiles' => [],
        'mcp.formy.clients.cache_store' => 'database',
    ]);
}

it('does not install native modules or resolve storage in a default application', function () {
    expect(app(McpOperationBootstrap::class)->register())->toBeNull()
        ->and(app()->bound(McpOperationInstallation::class))->toBeFalse()
        ->and(app()->resolved(EncryptedArtifactStore::class))->toBeFalse()
        ->and(app()->bound(McpToolCallHandler::class))->toBeFalse();
});

it('uses the real provider to install identical native components for HTTP and console applications', function () {
    configureProductionExportModule();
    $canonical = [];
    foreach ([
        OperationRegistry::class, OperationSchemaRegistry::class, OperationAdapters::class,
        McpOperationPolicies::class, ApprovalPreviewContracts::class, EffectExecutors::class,
    ] as $class) {
        $canonical[$class] = app($class);
    }
    DB::connection()->beforeExecuting(static function (): void {
        throw new LogicException('Module assembly must not read customer or authority data.');
    });
    (new McpServiceProvider(app()))->boot();
    $installed = app(McpOperationInstallation::class);
    $components = app(ExportComponents::class);
    expect(app(McpOperationBootstrap::class)->register())->toBe($installed)
        ->and($installed->registry->all())->toHaveKeys(['submissions.export'])
        ->and($installed->registry->registered('submissions.export', 1)->adapter)->toBe($components->adapter)
        ->and($installed->reads)->toBe([$components->metadata])
        ->and($installed->records)->toHaveCount(2)
        ->and($installed->admissionsEnabled())->toBeFalse()
        ->and(app()->bound(McpReadRegistry::class))->toBeFalse()
        ->and(app()->bound(McpToolCallHandler::class))->toBeFalse()
        ->and(Route::has('mcp.resource'))->toBeFalse()
        ->and(Route::has('mcp.artifacts.content'))->toBeFalse();
    foreach ($canonical as $class => $instance) {
        expect(app($class))->toBe($instance);
    }
    foreach (['operations.status', 'operations.result'] as $id) {
        expect(app(McpOperationPolicies::class)->has($id))->toBeTrue();
    }
    Http::assertNothingSent();
    Queue::assertNothingPushed();
});

function bootMcpProviderForWebRequest(string $path, array $server = []): void
{
    $console = (fn () => $this->isRunningInConsole)->call(app());
    (fn () => $this->isRunningInConsole = false)->call(app());
    app()->instance('request', Request::create($path, server: $server));
    try {
        expect(app()->runningInConsole())->toBeFalse();
        (new McpServiceProvider(app()))->boot();
    } finally {
        (fn () => $this->isRunningInConsole = $console)->call(app());
    }
}

it('skips native module assembly for web requests outside the MCP surface', function (string $path) {
    configureProductionExportModule();
    config(['mcp.formy.artifacts.enabled' => true]);
    expect(McpServiceProvider::installsOperations(false, Request::create($path)))->toBeFalse();

    bootMcpProviderForWebRequest($path);

    expect(app()->bound(McpOperationInstallation::class))->toBeFalse()
        ->and(app()->bound(McpOperationToolRegistry::class))->toBeFalse()
        ->and(app()->bound(McpApprovalContinuation::class))->toBeFalse()
        ->and(app()->bound(ExportComponents::class))->toBeFalse()
        ->and(app()->resolved(EncryptedArtifactStore::class))->toBeFalse()
        ->and(app(OperationAdapters::class)->has('submissions.export', 1))->toBeFalse()
        ->and(Route::has('mcp.artifacts.content'))->toBeFalse();
    Http::assertNothingSent();
    Queue::assertNothingPushed();
})->with(['/api/templates', '/forms/sample-form', '/', '/.well-known/oauth-protected-resource/mcp', '/mcpx', '/api/mcp', '/mcp', '/mcp/']);

it('assembles native modules for the MCP resource only once authentication accepts the request', function () {
    configureProductionExportModule();
    McpOAuth::configureManaged();
    config([
        'mcp.formy.enabled' => true,
        'mcp.formy.runtime.cursor_key' => 'base64:'.base64_encode(str_repeat('q', 32)),
        'mcp.formy.transport.allowed_origins' => '["https://client.example.test"]',
    ]);

    bootMcpProviderForWebRequest('/mcp');
    Route::getRoutes()->refreshNameLookups();
    expect(Route::has('mcp.resource'))->toBeTrue()
        ->and(app()->bound(McpOperationInstallation::class))->toBeFalse();

    // Rejected before authentication succeeds: a missing or invalid token, a bad method or body.
    McpReadRuntime::request('invalid')->assertUnauthorized();
    $this->call('POST', '/mcp')->assertStatus(415);
    $this->call('PUT', '/mcp')->assertStatus(405);
    expect(app()->bound(McpOperationInstallation::class))->toBeFalse()
        ->and(app()->bound(McpOperationToolRegistry::class))->toBeFalse()
        ->and(app()->bound(ExportComponents::class))->toBeFalse()
        ->and(app()->resolved(EncryptedArtifactStore::class))->toBeFalse()
        ->and(app(OperationAdapters::class)->has('submissions.export', 1))->toBeFalse();

    $token = McpReadRuntime::managedToken($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    McpReadRuntime::request($token['access_token'])->assertOk();
    $installed = app(McpOperationInstallation::class);
    expect(app(McpOperationBootstrap::class)->register())->toBe($installed)
        ->and($installed->registry->registered('submissions.export', 1)->adapter)->toBe(app(ExportComponents::class)->adapter)
        ->and($installed->records)->toHaveCount(2)
        ->and(app(McpReadRegistry::class)->all())->toHaveKey('artifacts.redeem');

    McpReadRuntime::request($token['access_token'])->assertOk();
    expect(app(McpOperationInstallation::class))->toBe($installed);
});

it('never assembles at boot for an MCP path reached through the front controller', function (string $path) {
    // What php-fpm passes for /api/index.php/mcp/... (nginx strips /api): Symfony takes
    // /index.php (or its percent-encoded form) as the base URL, so Laravel's path is still
    // mcp/... and the route matches.
    $server = ['SCRIPT_NAME' => '/index.php', 'SCRIPT_FILENAME' => public_path('index.php')];
    $request = Request::create($path, server: $server);
    expect(strtolower(rawurldecode($request->getBaseUrl())))->toBe('/index.php')
        ->and($request->is('mcp/*'))->toBeTrue()
        ->and(McpServiceProvider::installsOperations(false, $request))->toBeFalse()
        ->and(McpServiceProvider::installsOperations(false, Request::create(substr($path, strpos($path, '/mcp/')), server: $server)))->toBeTrue();

    configureProductionExportModule();
    config(['mcp.formy.artifacts.enabled' => true]);
    bootMcpProviderForWebRequest($path, $server);

    expect(app()->bound(McpOperationInstallation::class))->toBeFalse()
        ->and(app()->bound(McpOperationToolRegistry::class))->toBeFalse()
        ->and(app()->bound(ExportComponents::class))->toBeFalse()
        ->and(app()->resolved(EncryptedArtifactStore::class))->toBeFalse();
})->with([
    '/index.php/mcp/oauth/token',
    '/index.php/mcp/connections',
    '/index.php/mcp/approvals/0b6f9a3e-1d2c-4e5f-8a9b-0c1d2e3f4a5b/bind',
    '/index%2Ephp/mcp/x',
]);

it('installs native modules for web requests on the MCP surface', function (string $path) {
    configureProductionExportModule();
    config(['mcp.formy.artifacts.enabled' => true]);
    expect(McpServiceProvider::installsOperations(false, Request::create($path)))->toBeTrue()
        ->and(McpServiceProvider::installsOperations(true, Request::create('/api/templates')))->toBeTrue()
        ->and(McpServiceProvider::installsOperations(false, null))->toBeTrue();

    bootMcpProviderForWebRequest($path);

    $installed = app(McpOperationInstallation::class);
    expect(app(McpOperationBootstrap::class)->register())->toBe($installed)
        ->and($installed->registry->registered('submissions.export', 1)->adapter)->toBe(app(ExportComponents::class)->adapter)
        ->and($installed->records)->toHaveCount(2)
        ->and(Route::has('mcp.artifacts.content'))->toBeTrue();
})->with([
    '/mcp/oauth/token',
    '/mcp/connections',
    '/mcp/approvals/0b6f9a3e-1d2c-4e5f-8a9b-0c1d2e3f4a5b/bind',
    '/mcp/artifacts/0b6f9a3e-1d2c-4e5f-8a9b-0c1d2e3f4a5b/content',
]);

it('keeps installed historical formats when new admissions are paused', function () {
    configureProductionExportModule();
    config(['mcp.formy.operations.admission_enabled' => true]);
    $installed = app(McpOperationBootstrap::class)->register();
    expect($installed->admissionsEnabled())->toBeTrue();
    config(['mcp.formy.operations.admission_enabled' => false]);
    expect(app(McpOperationBootstrap::class)->register())->toBe($installed)
        ->and($installed->admissionsEnabled())->toBeFalse()
        ->and($installed->records)->toHaveCount(2)
        ->and($installed->registry->registered('submissions.export', 1))->not->toBeNull();
});

it('assembles cancellation after every selected origin before capturing all record formats', function () {
    configureProductionExportModule();
    config(['mcp.formy.operations.modules' => ['cancellation', 'submission_exports', 'form_lifecycle', 'draft_authoring']]);
    $adapters = app(OperationAdapters::class);
    $policies = app(McpOperationPolicies::class);
    $previews = app(ApprovalPreviewContracts::class);
    DB::connection()->beforeExecuting(static function (): void {
        throw new LogicException('Cancellation runtime assembly must not probe domain readiness or customer data.');
    });

    $installed = app(McpOperationBootstrap::class)->register();
    $binding = $installed->registry->registered('operations.cancel', 1);
    expect($installed->registry->all())->toHaveCount(9)
        ->and($binding->tool)->toBe(app(CancellationTool::class))
        ->and($binding->adapter)->toBe(app(CancellationAdapter::class))
        ->and($binding->policy)->toBe(app(CancellationPolicy::class))
        ->and($policies->forOperation('operations.cancel'))->toBe($binding->policy)
        ->and(app(OperationAdapters::class))->toBe($adapters)
        ->and(app(McpOperationPolicies::class))->toBe($policies)
        ->and(app(ApprovalPreviewContracts::class))->toBe($previews)
        ->and($installed->records)->toHaveCount(2)
        ->and($installed->admissionsEnabled())->toBeFalse()
        ->and(app()->bound(McpToolCallHandler::class))->toBeFalse()
        ->and(Route::has('mcp.resource'))->toBeFalse();
    foreach ($installed->records as $contract) {
        $descriptor = (new OperationRecordTool($contract, new McpRuntimeLimits()))->toArray();
        $bytes = strlen(json_encode($descriptor, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
        expect((new OperationRecordTool($contract, new McpRuntimeLimits(maxResponseBytes: $bytes)))->toArray())->toEqual($descriptor)
            ->and(fn () => (new OperationRecordTool($contract, new McpRuntimeLimits(maxResponseBytes: $bytes - 1)))->toArray())
            ->toThrow(LogicException::class);
        $cases = $contract->outputJsonSchema()['oneOf'];
        expect($cases)->toHaveCount(10)
            ->and(array_pop($cases)['properties']->kind['enum'])->toBe(['error']);
        $captured = [];
        foreach ($cases as $case) {
            $data = $case['properties']->data;
            $receipt = $contract->operation->id === 'operations.status' ? $data : $data['properties']->receipt;
            $captured[] = $receipt['properties']->operation_type['enum'][0];
        }
        expect($captured)->toBe(array_keys($installed->registry->all()));
    }
    expect(app(McpOperationBootstrap::class)->register())->toBe($installed);
    Http::assertNothingSent();
    Queue::assertNothingPushed();
});

it('does not resolve private export storage for cancellation of native draft formats', function () {
    configureProductionExportModule();
    config([
        'mcp.formy.operations.modules' => ['cancellation', 'draft_authoring'],
        'mcp.formy.artifacts.disk' => null,
    ]);
    DB::connection()->beforeExecuting(static function (): void {
        throw new LogicException('Cancellation format installation must not query native authority.');
    });
    $installed = app(McpOperationBootstrap::class)->register();
    expect(array_keys($installed->registry->all()))->toBe([
        'forms.calculations.draft', 'forms.fields.draft', 'forms.logic.draft', 'forms.settings.draft', 'operations.cancel',
    ])
        ->and(app()->resolved(EncryptedArtifactStore::class))->toBeFalse()
        ->and($installed->reads)->toBe([])
        ->and($installed->records)->toHaveCount(2);
});

it('registers genuine draft formats without storage while native capability readiness remains closed', function () {
    configureProductionExportModule();
    config(['mcp.formy.operations.modules' => ['draft_authoring'], 'mcp.formy.artifacts.disk' => null]);
    DB::connection()->beforeExecuting(static function (): void {
        throw new LogicException('Draft module assembly must not query native facts.');
    });
    $installed = app(McpOperationBootstrap::class)->register();
    expect($installed->registry->all())->toHaveCount(4)
        ->and($installed->registry->ready())->toBe([])
        ->and($installed->reads)->toBe([])
        ->and($installed->records)->toHaveCount(2)
        ->and(app()->resolved(EncryptedArtifactStore::class))->toBeFalse();
});

it('rejects absent explicit export storage before installing any domain policy', function () {
    configureProductionExportModule();
    config(['mcp.formy.artifacts.disk' => null]);
    expect(fn () => app(McpOperationBootstrap::class)->register())->toThrow(LogicException::class)
        ->and(app(OperationAdapters::class)->has('submissions.export', 1))->toBeFalse()
        ->and(app(McpOperationPolicies::class)->has('operations.result'))->toBeFalse()
        ->and(app()->bound(McpOperationInstallation::class))->toBeFalse();
});

it('requires the installed native export even when route loading is skipped for a cache', function (bool $cached) {
    config(['mcp.formy.artifacts.enabled' => true]);
    app()->instance('routes.cached', $cached);
    expect(app()->routesAreCached())->toBe($cached)
        ->and(fn () => (new McpServiceProvider(app()))->boot())->toThrow(LogicException::class)
        ->and(app()->resolved(EncryptedArtifactStore::class))->toBeFalse();
})->with(['uncached' => [false], 'cached' => [true]]);

it('rejects installation changes and lost canonical dependencies instead of repairing them', function (string $change) {
    configureProductionExportModule();
    app(McpOperationBootstrap::class)->register();
    match ($change) {
        'configuration' => config(['mcp.formy.operations.modules' => []]),
        'registry' => app()->instance(OperationAdapters::class, new OperationAdapters()),
        'operation registry' => app()->offsetUnset(McpOperationToolRegistry::class),
        'continuation' => app()->offsetUnset(McpApprovalContinuation::class),
    };
    expect(fn () => app(McpOperationBootstrap::class)->register())->toThrow(LogicException::class);
})->with(['configuration', 'registry', 'operation registry', 'continuation']);

it('rejects operation assembly inside an existing transaction before physical storage access', function () {
    configureProductionExportModule();
    DB::beginTransaction();
    try {
        expect(fn () => app(McpOperationBootstrap::class)->register())->toThrow(LogicException::class)
            ->and(app()->resolved(EncryptedArtifactStore::class))->toBeFalse()
            ->and(is_dir($this->operationStorageRoot))->toBeFalse();
    } finally {
        DB::rollBack();
    }
});
