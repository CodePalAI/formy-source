<?php

use App\Service\Forms\FormLifecycleOperations;
use App\Service\Forms\NativeFormInitialization;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Lifecycle\FormLifecycleAccess;
use App\Service\Mcp\Lifecycle\FormLifecycleModule;
use App\Service\Mcp\Lifecycle\FormLifecycleReadiness;
use App\Service\Mcp\Lifecycle\FormCreateAdapter;
use App\Service\Mcp\Lifecycle\FormCreatePolicy;
use App\Service\Mcp\Lifecycle\FormCreateTool;
use App\Service\Mcp\Lifecycle\FormCreationClaims;
use App\Service\Mcp\Lifecycle\FormCreationDiscovery;
use App\Service\Mcp\Lifecycle\FormTrashAdapter;
use App\Service\Mcp\Lifecycle\FormTrashPolicy;
use App\Service\Mcp\Lifecycle\FormTrashTool;
use App\Service\Mcp\Lifecycle\FormUnpublishAdapter;
use App\Service\Mcp\Lifecycle\FormUnpublishPolicy;
use App\Service\Mcp\Lifecycle\FormUnpublishTool;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Projections\Lifecycle\UnpublishResult;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashPreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\CreatePreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishPreviewContract;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Illuminate\Container\Container;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\McpFormLifecycle;
use Tests\Helpers\McpFormUnpublish;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

function lifecycleModuleBindings(): array
{
    return [
        FormTrashAdapter::class, FormTrashPolicy::class, TrashPreviewContract::class, FormTrashTool::class,
        FormUnpublishAdapter::class, FormUnpublishPolicy::class, UnpublishPreviewContract::class, FormUnpublishTool::class,
        FormCreateAdapter::class, FormCreatePolicy::class, CreatePreviewContract::class, FormCreateTool::class,
        NativeFormInitialization::class, FormCreationClaims::class, FormCreationDiscovery::class,
    ];
}

function assertLifecycleModuleUnchanged(array $registries, array $before, Container $container, array $bound = []): void
{
    foreach ($registries as $class => $registry) {
        expect($registry)->toEqual($before[$class]);
    }
    foreach (lifecycleModuleBindings() as $class) {
        expect($container->bound($class))->toBe(in_array($class, $bound, true));
    }
}

beforeEach(function () {
    $this->lifecycleContainer = new Container();
    $operations = OperationRegistry::application();
    $this->lifecycleRegistries = [
        OperationRegistry::class => $operations,
        OperationSchemaRegistry::class => new OperationSchemaRegistry($operations, ['webhook']),
        OperationAdapters::class => new OperationAdapters(),
        McpOperationPolicies::class => new McpOperationPolicies(),
        ApprovalPreviewContracts::class => new ApprovalPreviewContracts(),
    ];
    foreach ($this->lifecycleRegistries as $class => $registry) {
        $this->lifecycleContainer->instance($class, $registry);
    }
    $this->lifecycleModule = new FormLifecycleModule();
});

it('assembles only the three exact lifecycle profiles without domain or bootstrap effects', function () {
    $beforeConfig = config()->all();
    $beforeRoutes = app('router')->getRoutes()->getRoutes();
    Event::fake();
    Http::preventStrayRequests();
    Http::fake();
    Queue::fake();
    Mail::fake();
    DB::connection()->enableQueryLog();
    DB::connection()->flushQueryLog();

    $tools = $this->lifecycleModule->register($this->lifecycleContainer);

    expect(array_is_list($tools))->toBeTrue()
        ->and(array_map(fn ($tool) => $tool->adapter()->operationId(), $tools))->toBe(['forms.trash', 'forms.visibility', 'forms.create'])
        ->and($this->lifecycleContainer->make(FormTrashTool::class))->toBe($tools[0])
        ->and($this->lifecycleContainer->make(FormUnpublishTool::class))->toBe($tools[1])
        ->and($this->lifecycleContainer->make(FormCreateTool::class))->toBe($tools[2]);
    foreach ($tools as $tool) {
        $adapter = $tool->adapter();
        $id = $adapter->operationId();
        $previewClass = match ($id) {
            'forms.trash' => TrashPreviewContract::class,
            'forms.visibility' => UnpublishPreviewContract::class,
            'forms.create' => CreatePreviewContract::class,
        };
        expect($tool->ready())->toBeFalse()
            ->and($this->lifecycleRegistries[OperationAdapters::class]->get($id, 1))->toBe($adapter)
            ->and($this->lifecycleContainer->make($adapter::class))->toBe($adapter)
            ->and($this->lifecycleRegistries[McpOperationPolicies::class]->forOperation($id))->toBe($tool->policy())
            ->and($this->lifecycleContainer->make($tool->policy()::class))->toBe($tool->policy())
            ->and($this->lifecycleRegistries[ApprovalPreviewContracts::class]->forOperation($id, 1))
            ->toBe($this->lifecycleContainer->make($previewClass));
    }
    foreach (['operations.status', 'operations.result', 'operations.cancel', 'forms.restore', 'forms.move', 'forms.availability'] as $id) {
        expect($this->lifecycleRegistries[McpOperationPolicies::class]->has($id))->toBeFalse()
            ->and(fn () => $this->lifecycleRegistries[OperationAdapters::class]->get($id))->toThrow(OperationException::class);
    }
    $input = (object) [
        'variant' => 'draft', 'workspace_id' => 1,
        'targets' => [(object) ['form_id' => 42, 'expected_revision' => 1]],
        'idempotency_key' => '22222222-2222-4222-8222-222222222222',
    ];
    expect($tools[1]->adapter()->validate($input)->variant)->toBe('draft');
    $input->variant = 'publish';
    expect($tools[1]->adapter()->validate($input)->variant)->toBe('publish');
    $input->variant = 'closed';
    expect(fn () => $tools[1]->adapter()->validate($input))->toThrow(ContractViolation::class)
        ->and(config()->all())->toBe($beforeConfig)
        ->and(app('router')->getRoutes()->getRoutes())->toBe($beforeRoutes)
        ->and(DB::connection()->getQueryLog())->toBe([]);
    Event::assertNothingDispatched();
    Http::assertNothingSent();
    Queue::assertNothingPushed();
    Mail::assertNothingOutgoing();
});

it('requires every core registry binding before resolving or registering anything', function (string $missing) {
    $before = array_map(fn ($registry) => clone $registry, $this->lifecycleRegistries);
    $this->lifecycleContainer->forgetInstance($missing);
    $nativeResolutions = 0;
    $this->lifecycleContainer->bind(FormLifecycleOperations::class, function () use (&$nativeResolutions) {
        $nativeResolutions++;
        throw new RuntimeException('Native construction must not run.');
    });

    expect(fn () => $this->lifecycleModule->register($this->lifecycleContainer))->toThrow(LogicException::class)
        ->and($nativeResolutions)->toBe(0);
    assertLifecycleModuleUnchanged($this->lifecycleRegistries, $before, $this->lifecycleContainer);
})->with([
    OperationRegistry::class, OperationSchemaRegistry::class, OperationAdapters::class,
    McpOperationPolicies::class, ApprovalPreviewContracts::class,
]);

it('rejects wrong-type or transient core registries without partial registration', function (string $class, string $kind) {
    $before = array_map(fn ($registry) => clone $registry, $this->lifecycleRegistries);
    if ($kind === 'wrong_type') {
        $this->lifecycleContainer->instance($class, new stdClass());
    } else {
        $registry = $this->lifecycleRegistries[$class];
        $this->lifecycleContainer->bind($class, static fn () => clone $registry);
    }

    expect(fn () => $this->lifecycleModule->register($this->lifecycleContainer))->toThrow(LogicException::class);
    assertLifecycleModuleUnchanged($this->lifecycleRegistries, $before, $this->lifecycleContainer);
})->with([
    OperationRegistry::class, OperationSchemaRegistry::class, OperationAdapters::class,
    McpOperationPolicies::class, ApprovalPreviewContracts::class,
])->with(['wrong_type', 'transient']);

it('does not replace any existing lifecycle class binding', function (string $class) {
    $before = array_map(fn ($registry) => clone $registry, $this->lifecycleRegistries);
    $existing = new stdClass();
    $this->lifecycleContainer->instance($class, $existing);

    expect(fn () => $this->lifecycleModule->register($this->lifecycleContainer))->toThrow(LogicException::class)
        ->and($this->lifecycleContainer->make($class))->toBe($existing);
    assertLifecycleModuleUnchanged($this->lifecycleRegistries, $before, $this->lifecycleContainer, [$class]);
})->with(lifecycleModuleBindings());

it('preflights a later profile conflict across all registries before committing the first profile', function (string $conflict) {
    $access = new FormLifecycleAccess();
    $adapter = new FormUnpublishAdapter(
        $access,
        $this->lifecycleContainer->make(FormLifecycleOperations::class),
        $this->lifecycleRegistries[ApprovalPreviewContracts::class],
        new UnpublishResult(),
    );
    $tool = new FormUnpublishTool(
        $adapter,
        $access,
        new UnpublishPreviewContract(),
        new FormLifecycleReadiness(
            $this->lifecycleContainer,
            $this->lifecycleRegistries[OperationRegistry::class],
            $this->lifecycleRegistries[OperationSchemaRegistry::class],
            $this->lifecycleRegistries[OperationAdapters::class],
            $this->lifecycleRegistries[McpOperationPolicies::class],
            $this->lifecycleRegistries[ApprovalPreviewContracts::class],
        ),
    );
    match ($conflict) {
        'adapter' => $this->lifecycleRegistries[OperationAdapters::class]->register($adapter),
        'policy' => $this->lifecycleRegistries[McpOperationPolicies::class]->register('forms.visibility', $tool->policy()),
        'preview' => $this->lifecycleRegistries[ApprovalPreviewContracts::class]->register(new UnpublishPreviewContract()),
    };
    $before = array_map(fn ($registry) => clone $registry, $this->lifecycleRegistries);
    $exception = match ($conflict) {
        'adapter' => OperationException::class,
        'policy' => LogicException::class,
        'preview' => InvalidArgumentException::class,
    };

    expect(fn () => $this->lifecycleModule->register($this->lifecycleContainer))->toThrow($exception);
    assertLifecycleModuleUnchanged($this->lifecycleRegistries, $before, $this->lifecycleContainer);
})->with(['adapter', 'policy', 'preview']);

it('rejects mismatched later-profile metadata or schema without retaining the earlier profile', function (string $mismatch) {
    $manifest = $this->lifecycleRegistries[OperationRegistry::class]->manifest();
    foreach ($manifest['operations'] as &$operation) {
        if ($operation['id'] === 'forms.visibility') {
            $operation['version'] = 2;
        }
    }
    unset($operation);
    $different = OperationRegistry::fromArray($manifest);
    $class = $mismatch === 'metadata' ? OperationRegistry::class : OperationSchemaRegistry::class;
    $this->lifecycleRegistries[$class] = $mismatch === 'metadata'
        ? $different : new OperationSchemaRegistry($different, ['webhook']);
    $this->lifecycleContainer->instance($class, $this->lifecycleRegistries[$class]);
    $before = array_map(fn ($registry) => clone $registry, $this->lifecycleRegistries);

    expect(fn () => $this->lifecycleModule->register($this->lifecycleContainer))->toThrow(LogicException::class);
    assertLifecycleModuleUnchanged($this->lifecycleRegistries, $before, $this->lifecycleContainer);
})->with(['metadata', 'schema']);

it('does not retain lifecycle registrations when native dependency construction fails', function () {
    $before = array_map(fn ($registry) => clone $registry, $this->lifecycleRegistries);
    $this->lifecycleContainer->bind(FormLifecycleOperations::class, static fn () => throw new RuntimeException('Synthetic constructor failure.'));

    expect(fn () => $this->lifecycleModule->register($this->lifecycleContainer))->toThrow(RuntimeException::class);
    assertLifecycleModuleUnchanged($this->lifecycleRegistries, $before, $this->lifecycleContainer);
});

it('rejects repeat registration without replacing successful instance identities', function () {
    $tools = $this->lifecycleModule->register($this->lifecycleContainer);
    $before = array_map(fn ($registry) => clone $registry, $this->lifecycleRegistries);

    expect(fn () => $this->lifecycleModule->register($this->lifecycleContainer))->toThrow(LogicException::class);
    assertLifecycleModuleUnchanged($this->lifecycleRegistries, $before, $this->lifecycleContainer, lifecycleModuleBindings());
    expect($this->lifecycleContainer->make(FormTrashTool::class))->toBe($tools[0])
        ->and($this->lifecycleContainer->make(FormUnpublishTool::class))->toBe($tools[1]);
});

it('preserves unrelated native core policies adapters and previews', function () {
    McpOperations::configure(durable: true);
    foreach ([OperationRegistry::class, OperationSchemaRegistry::class] as $class) {
        app()->instance($class, $this->lifecycleRegistries[$class]);
    }
    $adapters = app(OperationAdapters::class);
    $policies = app(McpOperationPolicies::class);
    $previews = app(ApprovalPreviewContracts::class);
    $existingAdapter = $adapters->get('forms.fields.draft');
    $existingPreview = $previews->forOperation('forms.fields.draft', 1);
    $recordPolicies = [];
    foreach (['operations.status', 'operations.result', 'operations.cancel'] as $id) {
        $recordPolicies[$id] = $policies->forOperation($id);
    }

    $tools = $this->lifecycleModule->register(app());

    expect($tools)->toHaveCount(3)
        ->and(app(OperationAdapters::class))->toBe($adapters)
        ->and(app(McpOperationPolicies::class))->toBe($policies)
        ->and(app(ApprovalPreviewContracts::class))->toBe($previews)
        ->and($adapters->get('forms.fields.draft'))->toBe($existingAdapter)
        ->and($previews->forOperation('forms.fields.draft', 1))->toBe($existingPreview);
    foreach ($recordPolicies as $id => $policy) {
        expect($policies->forOperation($id))->toBe($policy);
    }
});

it('uses the production module identities through either lifecycle helper', function (string $helper) {
    $helper::configure();
    foreach ([FormTrashTool::class, FormUnpublishTool::class, FormCreateTool::class] as $class) {
        $tool = app($class);
        $id = $tool->adapter()->operationId();
        expect($tool->ready())->toBeFalse()
            ->and(app($class))->toBe($tool)
            ->and(app(OperationAdapters::class)->get($id))->toBe($tool->adapter())
            ->and(app(McpOperationPolicies::class)->forOperation($id))->toBe($tool->policy())
            ->and(app(ApprovalPreviewContracts::class)->has($id, 1))->toBeTrue();
    }
})->with([McpFormLifecycle::class, McpFormUnpublish::class]);
