<?php

use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Artifacts\ArtifactMaintenance;
use App\Service\Mcp\Artifacts\ArtifactRecords;
use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Artifacts\ExportLifecycleRegistration;
use App\Service\Mcp\Artifacts\McpArtifactAccess;
use App\Service\Mcp\Auth\McpExecutionGrants;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Exports\ExportComponents;
use App\Service\Mcp\Exports\ExportLimits;
use App\Service\Mcp\Exports\ExportModule;
use App\Service\Mcp\Exports\ExportPlan;
use App\Service\Mcp\Exports\ExportReadiness;
use App\Service\Mcp\Exports\ExportSources;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationRecordPolicy;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Illuminate\Container\Container;
use Illuminate\Contracts\Container\Container as ContainerContract;
use Illuminate\Contracts\Encryption\Encrypter;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;

function exportModuleBindings(): array
{
    return [
        ExportSources::class, ArtifactRecords::class, ArtifactMaintenance::class,
        McpArtifactAccess::class, ExportReadiness::class, ExportComponents::class,
    ];
}

function assertExportModuleUnchanged(array $registries, array $before, Container $container, array $bound = []): void
{
    foreach ($registries as $class => $registry) {
        expect($registry)->toEqual($before[$class]);
    }
    foreach (exportModuleBindings() as $class) {
        expect($container->bound($class))->toBe(array_key_exists($class, $bound));
        if (array_key_exists($class, $bound)) {
            expect($container->make($class))->toBe($bound[$class]);
        }
    }
}

beforeEach(function () {
    $operations = OperationRegistry::application();
    $this->exportRegistries = [
        OperationRegistry::class => $operations,
        OperationSchemaRegistry::class => new OperationSchemaRegistry($operations, ['webhook']),
        OperationAdapters::class => new OperationAdapters(),
        McpOperationPolicies::class => new McpOperationPolicies(),
        ApprovalPreviewContracts::class => new ApprovalPreviewContracts(),
        EffectExecutors::class => new EffectExecutors(),
    ];
    foreach ($this->exportRegistries as $class => $registry) {
        $this->app->instance($class, $registry);
    }
    $this->exportLimits = new ExportLimits();
    $this->exportStore = new EncryptedArtifactStore(
        Mockery::mock(FilesystemAdapter::class),
        Mockery::mock(Encrypter::class),
        $this->exportLimits,
    );
    $this->app->instance(EncryptedArtifactStore::class, $this->exportStore);
    $this->app->instance(ExportLimits::class, $this->exportLimits);
    $this->exportModule = new ExportModule();
});

it('registers the exact v1 export components without querying storage readiness domains or bootstrap', function () {
    $configuration = hash('sha256', serialize(config()->all()));
    $routes = app('router')->getRoutes()->getRoutes();
    Event::fake();
    Http::preventStrayRequests();
    Http::fake();
    Queue::fake();
    Mail::fake();
    $queries = [];
    DB::listen(function (QueryExecuted $query) use (&$queries) {
        $queries[] = $query->sql;
    });

    $components = $this->exportModule->register($this->app, $this->exportStore, $this->exportLimits);

    expect($components)->toBeInstanceOf(ExportComponents::class)
        ->and(app(ExportComponents::class))->toBe($components)
        ->and(app(OperationAdapters::class)->get('submissions.export', 1))->toBe($components->adapter)
        ->and(app(McpOperationPolicies::class)->forOperation('submissions.export'))->toBe($components->policy)
        ->and(app(ApprovalPreviewContracts::class)->forOperation('submissions.export', 1))->toBe($components->preview)
        ->and(app(EffectExecutors::class)->get(ExportPlan::EXECUTOR))->toBe($components->executor)
        ->and($components->tool->adapter())->toBe($components->adapter)
        ->and($components->tool->policy())->toBe($components->policy)
        ->and((new ReflectionProperty($components->metadata, 'access'))->getValue($components->metadata))->toBe(app(McpArtifactAccess::class))
        ->and((new ReflectionProperty($components->metadata, 'readiness'))->getValue($components->metadata))->toBe(app(ExportReadiness::class))
        ->and((new ReflectionProperty($components->tool, 'readiness'))->getValue($components->tool))->toBe(app(ExportReadiness::class))
        ->and((new ReflectionProperty($components->executor, 'store'))->getValue($components->executor))->toBe($this->exportStore)
        ->and(app(EncryptedArtifactStore::class))->toBe($this->exportStore)
        ->and(app(ExportLimits::class))->toBe($this->exportLimits)
        ->and(ExportLifecycleRegistration::installed($this->app))->toBeFalse();
    foreach ($this->exportRegistries as $class => $registry) {
        expect(app($class))->toBe($registry);
    }
    foreach (['operations.status', 'operations.result', 'operations.cancel', 'artifacts.redeem'] as $id) {
        expect(app(McpOperationPolicies::class)->has($id))->toBeFalse()
            ->and(app(OperationAdapters::class)->has($id, 1))->toBeFalse()
            ->and(app(ApprovalPreviewContracts::class)->has($id, 1))->toBeFalse();
    }
    $input = (object) [
        'workspace_id' => 1, 'form_id' => 1, 'expected_revision' => 1,
        'idempotency_key' => '22222222-2222-4222-8222-222222222222',
        'fields' => ['name'], 'status' => 'completed', 'format' => 'csv',
        'selection' => (object) ['kind' => 'ids', 'submission_ids' => [1], 'order' => []],
    ];
    foreach (['csv', 'json', 'xlsx'] as $format) {
        $input->format = $format;
        expect($components->adapter->validate($input)->format)->toBe($format);
    }
    $input->format = 'pdf_zip';
    expect(fn () => $components->adapter->validate($input))->toThrow(ContractViolation::class);
    $input->format = 'json';
    $input->status = 'partial';
    expect(fn () => $components->adapter->validate($input))->toThrow(ContractViolation::class)
        ->and(hash('sha256', serialize(config()->all())))->toBe($configuration)
        ->and(app('router')->getRoutes()->getRoutes())->toBe($routes)
        ->and($queries)->toBe([]);
    Event::assertNothingDispatched();
    Http::assertNothingSent();
    Queue::assertNothingPushed();
    Mail::assertNothingOutgoing();
});

it('requires all canonical bindings before resolving domain dependencies', function (string $missing) {
    unset($this->app[$missing]);
    $before = array_map(fn ($registry) => clone $registry, $this->exportRegistries);
    $resolved = 0;
    $this->app->bind(McpExecutionGrants::class, function () use (&$resolved) {
        $resolved++;
        throw new RuntimeException('Export construction must not start.');
    });
    $bindings = $this->app->getBindings();

    expect(fn () => $this->exportModule->register($this->app, $this->exportStore, $this->exportLimits))
        ->toThrow(LogicException::class)
        ->and($resolved)->toBe(0)
        ->and($this->app->getBindings())->toBe($bindings);
    assertExportModuleUnchanged($this->exportRegistries, $before, $this->app);
})->with([
    OperationRegistry::class, OperationSchemaRegistry::class, OperationAdapters::class,
    McpOperationPolicies::class, ApprovalPreviewContracts::class, EffectExecutors::class,
]);

it('rejects wrong-type and genuinely transient canonical dependencies without partial installation', function (string $class, string $kind) {
    $registry = $this->exportRegistries[$class];
    unset($this->app[$class]);
    if ($kind === 'wrong type') {
        $this->app->instance($class, new stdClass());
    } else {
        $this->app->bind($class, fn () => clone $registry);
    }
    $before = array_map(fn ($value) => clone $value, $this->exportRegistries);
    $bindings = $this->app->getBindings();

    expect(fn () => $this->exportModule->register($this->app, $this->exportStore, $this->exportLimits))
        ->toThrow(LogicException::class)
        ->and($this->app->getBindings())->toBe($bindings);
    assertExportModuleUnchanged($this->exportRegistries, $before, $this->app);
})->with([
    OperationRegistry::class, OperationSchemaRegistry::class, OperationAdapters::class,
    McpOperationPolicies::class, ApprovalPreviewContracts::class, EffectExecutors::class,
])->with(['wrong type', 'transient']);

it('does not replace any existing owned export service', function (string $class) {
    $existing = new stdClass();
    $this->app->instance($class, $existing);
    $before = array_map(fn ($registry) => clone $registry, $this->exportRegistries);
    $bindings = $this->app->getBindings();

    expect(fn () => $this->exportModule->register($this->app, $this->exportStore, $this->exportLimits))
        ->toThrow(LogicException::class)
        ->and($this->app->getBindings())->toBe($bindings);
    assertExportModuleUnchanged($this->exportRegistries, $before, $this->app, [$class => $existing]);
})->with(exportModuleBindings());

it('preflights every domain registration including a late executor conflict before binding owned services', function (string $conflict) {
    $other = clone $this->app;
    $existing = ExportModule::components($other, $this->exportStore, $this->exportLimits);
    match ($conflict) {
        'adapter' => app(OperationAdapters::class)->register($existing->adapter),
        'policy' => app(McpOperationPolicies::class)->register('submissions.export', $existing->policy),
        'preview' => app(ApprovalPreviewContracts::class)->register($existing->preview),
        'executor' => app(EffectExecutors::class)->register(ExportPlan::EXECUTOR, $existing->executor),
    };
    $before = array_map(fn ($registry) => clone $registry, $this->exportRegistries);
    $bindings = $this->app->getBindings();
    $failure = match ($conflict) {
        'adapter', 'executor' => OperationException::class,
        'policy' => LogicException::class,
        'preview' => InvalidArgumentException::class,
    };

    expect(fn () => $this->exportModule->register($this->app, $this->exportStore, $this->exportLimits))
        ->toThrow($failure)
        ->and($this->app->getBindings())->toBe($bindings);
    assertExportModuleUnchanged($this->exportRegistries, $before, $this->app);
    expect(match ($conflict) {
        'adapter' => app(OperationAdapters::class)->get('submissions.export', 1),
        'policy' => app(McpOperationPolicies::class)->forOperation('submissions.export'),
        'preview' => app(ApprovalPreviewContracts::class)->forOperation('submissions.export', 1),
        'executor' => app(EffectExecutors::class)->get(ExportPlan::EXECUTOR),
    })->toBe(match ($conflict) {
        'adapter' => $existing->adapter, 'policy' => $existing->policy,
        'preview' => $existing->preview, 'executor' => $existing->executor,
    });
})->with(['adapter', 'policy', 'preview', 'executor']);

it('refuses mismatched export or artifact v2 metadata and schemas without upgrading the profile', function (string $id, string $mismatch) {
    $manifest = $this->exportRegistries[OperationRegistry::class]->manifest();
    foreach ($manifest['operations'] as &$operation) {
        if ($operation['id'] === $id) {
            $operation['version'] = 2;
        }
    }
    unset($operation);
    $different = OperationRegistry::fromArray($manifest);
    $class = $mismatch === 'metadata' ? OperationRegistry::class : OperationSchemaRegistry::class;
    $this->exportRegistries[$class] = $mismatch === 'metadata' ? $different : new OperationSchemaRegistry($different, ['webhook']);
    $this->app->instance($class, $this->exportRegistries[$class]);
    $before = array_map(fn ($registry) => clone $registry, $this->exportRegistries);

    expect(fn () => $this->exportModule->register($this->app, $this->exportStore, $this->exportLimits))
        ->toThrow(LogicException::class, 'The export module requires its exact canonical v1 operation and schema profiles.');
    assertExportModuleUnchanged($this->exportRegistries, $before, $this->app);
})->with(['submissions.export', 'artifacts.redeem'])->with(['metadata', 'schema']);

it('does not bind partial services when a late executor dependency fails', function () {
    $before = array_map(fn ($registry) => clone $registry, $this->exportRegistries);
    $container = Mockery::mock(ContainerContract::class);
    $container->shouldReceive('bound')->andReturnUsing(fn (string $class) => $this->app->bound($class));
    $container->shouldReceive('make')->andReturnUsing(function (string $class, array $parameters = []) {
        if ($class === McpExecutionGrants::class) {
            throw new RuntimeException('Synthetic final executor dependency failure.');
        }

        return $this->app->make($class, $parameters);
    });
    $container->shouldNotReceive('instance');

    expect(fn () => $this->exportModule->register($container, $this->exportStore, $this->exportLimits))
        ->toThrow(RuntimeException::class, 'Synthetic final executor dependency failure.');
    assertExportModuleUnchanged($this->exportRegistries, $before, $this->app);
});

it('uses the container contract and preserves the exact returned identities without constructor dependencies', function () {
    $container = Mockery::mock(ContainerContract::class);
    $container->shouldReceive('bound')->andReturnUsing(fn (string $class) => $this->app->bound($class));
    $container->shouldReceive('make')->andReturnUsing(fn (string $class, array $parameters = []) => $this->app->make($class, $parameters));
    $container->shouldReceive('instance')->times(6)->andReturnUsing(fn (string $class, object $instance) => $this->app->instance($class, $instance));

    $components = $this->exportModule->register($container, $this->exportStore, $this->exportLimits);

    expect(app(ExportComponents::class))->toBe($components)
        ->and((new ReflectionClass(ExportModule::class))->getConstructor())->toBeNull()
        ->and((new ReflectionMethod(ExportModule::class, 'register'))->isStatic())->toBeFalse()
        ->and(app(OperationAdapters::class)->get('submissions.export', 1))->toBe($components->adapter)
        ->and(app(McpOperationPolicies::class)->forOperation('submissions.export'))->toBe($components->policy)
        ->and(app(ApprovalPreviewContracts::class)->forOperation('submissions.export', 1))->toBe($components->preview)
        ->and(app(EffectExecutors::class)->get(ExportPlan::EXECUTOR))->toBe($components->executor);
});

it('preserves the existing components API without implicitly registering its domain', function () {
    $before = array_map(fn ($registry) => clone $registry, $this->exportRegistries);

    $components = ExportModule::components($this->app, $this->exportStore);

    expect(app(ExportComponents::class))->toBe($components)
        ->and($components->tool->adapter())->toBe($components->adapter)
        ->and($components->tool->policy())->toBe($components->policy);
    $bound = [];
    foreach (exportModuleBindings() as $class) {
        $bound[$class] = app($class);
    }
    assertExportModuleUnchanged($this->exportRegistries, $before, $this->app, $bound);
    expect(fn () => ExportModule::components($this->app, $this->exportStore))->toThrow(LogicException::class);
});

it('preserves caller-owned policies and rejects repeat registration without replacing anything', function () {
    $policy = app(OperationRecordPolicy::class);
    app(McpOperationPolicies::class)->register('operations.status', $policy);
    $components = $this->exportModule->register($this->app, $this->exportStore, $this->exportLimits);
    $before = array_map(fn ($registry) => clone $registry, $this->exportRegistries);
    $bound = [];
    foreach (exportModuleBindings() as $class) {
        $bound[$class] = app($class);
    }

    expect(fn () => $this->exportModule->register($this->app, $this->exportStore, $this->exportLimits))
        ->toThrow(LogicException::class)
        ->and(app(McpOperationPolicies::class)->forOperation('operations.status'))->toBe($policy)
        ->and(app(McpOperationPolicies::class)->has('operations.result'))->toBeFalse()
        ->and(app(McpOperationPolicies::class)->has('operations.cancel'))->toBeFalse()
        ->and(app(ExportComponents::class))->toBe($components);
    assertExportModuleUnchanged($this->exportRegistries, $before, $this->app, $bound);
});

it('rejects inconsistent module and store limits without any registration or binding', function () {
    $before = array_map(fn ($registry) => clone $registry, $this->exportRegistries);

    expect(fn () => $this->exportModule->register($this->app, $this->exportStore, new ExportLimits(fileBytes: 100)))
        ->toThrow(LogicException::class);
    assertExportModuleUnchanged($this->exportRegistries, $before, $this->app);
});
