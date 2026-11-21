<?php

use App\Mcp\Tools\LedgerOperationTool;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Cancellation\CancellationAdapter;
use App\Service\Mcp\Cancellation\CancellationModule;
use App\Service\Mcp\Cancellation\CancellationPolicy;
use App\Service\Mcp\Cancellation\CancellationTool;
use App\Service\Mcp\Control\McpCancellationAuthority;
use App\Service\Mcp\Control\McpCancellationOrigins;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationRecordPolicy;
use App\Service\Mcp\Runtime\McpApprovalContinuation;
use App\Service\Mcp\Runtime\McpOperationToolRegistry;
use App\Service\Mcp\Schemas\Cancellation\CancellationPreviewContract;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Route;
use Tests\TestHelpers\McpCommittedDatabase;
use Tests\Helpers\McpCancellationContracts;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    Http::preventStrayRequests();
    Queue::fake();
    config([
        'app.front_url' => 'https://formy.example.test',
        'mcp.formy.oauth.consent_url' => 'https://formy.example.test/settings/mcp/consent',
    ]);
});

it('atomically registers only its real control adapter policy and closed preview with no executor or activation', function () {
    $registries = [];
    foreach ([OperationRegistry::class, OperationSchemaRegistry::class, OperationAdapters::class,
        McpOperationPolicies::class, ApprovalPreviewContracts::class, EffectExecutors::class] as $class) {
        $registries[$class] = app($class);
    }
    $routes = count(Route::getRoutes());
    $modules = config('mcp.formy.operations.modules');
    DB::connection()->beforeExecuting(static function (): void {
        throw new LogicException('Cancellation assembly may not inspect customer data or perform work.');
    });
    $tool = (new CancellationModule())->register(app());
    $registry = new McpOperationToolRegistry(
        app(OperationRegistry::class),
        app(OperationSchemaRegistry::class),
        app(OperationAdapters::class),
        app(McpOperationPolicies::class),
        app(ApprovalPreviewContracts::class),
        new McpApprovalContinuation('https://formy.example.test', 'https://formy.example.test', fn () => time()),
        [$tool],
    );
    expect($tool)->toBeInstanceOf(CancellationTool::class)
        ->and($registry->registered('operations.cancel', 1)->adapter)->toBe($tool->adapter())
        ->and($registry->registered('operations.cancel', 1)->policy)->toBe($tool->policy())
        ->and(app(CancellationAdapter::class))->toBe($tool->adapter())
        ->and(app(CancellationPolicy::class))->toBe($tool->policy())
        ->and($tool->resultSchema()->jsonSchema())->toEqual(CancellationSchemas::result()->jsonSchema())
        ->and(app(OperationRegistry::class)->get('operations.cancel')->authorization->grants)->toContain(Grant::JobsRead, Grant::JobsCancel)
        ->and(config('mcp.formy.operations.modules'))->toBe($modules)
        ->and(config('mcp.formy.operations.admission_enabled'))->toBeFalse()
        ->and(count(Route::getRoutes()))->toBe($routes);
    foreach ($registries as $class => $instance) {
        expect(app($class))->toBe($instance);
    }
    $family = new LedgerOperationTool([$registry->registered('operations.cancel', 1)]);
    $native = McpCancellationContracts::input();
    $wire = (object) ['operation' => 'operations.cancel', ...get_object_vars($native)];
    expect($family->select($wire)->arguments)->toEqual($native)
        ->and(fn () => $family->select($native))->toThrow(ContractViolation::class)
        ->and(fn () => $tool->adapter()->validate($wire))->toThrow(ContractViolation::class);
    Queue::assertNothingPushed();
    Http::assertNothingSent();
});

it('keeps readiness closed without genuine supported origins and database capabilities', function () {
    $tool = (new CancellationModule())->register(app());
    expect($tool->ready())->toBeFalse()
        ->and(app(OperationAdapters::class)->has('submissions.export', 1))->toBeFalse()
        ->and(app()->bound(McpCancellationOrigins::class))->toBeTrue()
        ->and(app()->bound(McpCancellationAuthority::class))->toBeTrue();
});

it('rejects duplicate registration without replacing the exact canonical instances', function () {
    $module = new CancellationModule();
    $tool = $module->register(app());
    expect(fn () => $module->register(app()))->toThrow(LogicException::class)
        ->and(app(OperationAdapters::class)->get('operations.cancel', 1))->toBe($tool->adapter())
        ->and(app(McpOperationPolicies::class)->forOperation('operations.cancel'))->toBe($tool->policy());
});

it('rejects the old generic record policy without leaving a partially installed cancellation adapter', function () {
    $policies = app(McpOperationPolicies::class);
    $legacy = app(OperationRecordPolicy::class);
    $policies->register('operations.cancel', $legacy);
    expect(fn () => (new CancellationModule())->register(app()))->toThrow(LogicException::class)
        ->and(app(OperationAdapters::class)->has('operations.cancel', 1))->toBeFalse()
        ->and(app(ApprovalPreviewContracts::class)->has('operations.cancel', 1))->toBeFalse()
        ->and($policies->forOperation('operations.cancel'))->toBe($legacy)
        ->and(app()->bound(CancellationAdapter::class))->toBeFalse();
});

it('rejects a preview collision before changing any real registry', function () {
    app(ApprovalPreviewContracts::class)->register(new CancellationPreviewContract());
    expect(fn () => (new CancellationModule())->register(app()))->toThrow(InvalidArgumentException::class)
        ->and(app(OperationAdapters::class)->has('operations.cancel', 1))->toBeFalse()
        ->and(app(McpOperationPolicies::class)->has('operations.cancel'))->toBeFalse()
        ->and(app()->bound(CancellationTool::class))->toBeFalse();
});

it('rejects transient registry dependencies rather than preserving a misleading registrar receipt', function () {
    app()->forgetInstance(OperationAdapters::class);
    app()->bind(OperationAdapters::class, fn () => new OperationAdapters());
    expect(fn () => (new CancellationModule())->register(app()))->toThrow(LogicException::class)
        ->and(app(McpOperationPolicies::class)->has('operations.cancel'))->toBeFalse();
});
