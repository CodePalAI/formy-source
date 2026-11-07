<?php

use App\Events\Forms\FormSaved;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Authoring\DraftAuthoringAdapter;
use App\Service\Mcp\Authoring\DraftAuthoringModule;
use App\Service\Mcp\Authoring\DraftAuthoringPolicy;
use App\Service\Mcp\Authoring\DraftAuthoringTool;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationRecordPolicy;
use App\Service\Mcp\Runtime\McpOperationTool;
use App\Service\Mcp\Schemas\Authoring\AuthoringPreviewContract;
use App\Service\Mcp\Schemas\AuthoringSchemas;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Illuminate\Container\Container;
use Illuminate\Contracts\Container\Container as ContainerContract;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;

beforeEach(function () {
    $this->app->instance(OperationAdapters::class, new OperationAdapters());
    $this->app->instance(McpOperationPolicies::class, new McpOperationPolicies());
    $this->app->instance(ApprovalPreviewContracts::class, new ApprovalPreviewContracts());
    $this->app->instance(OperationSchemaRegistry::class, OperationSchemaRegistry::application());
    Http::preventStrayRequests();
    Mail::fake();
    Queue::fake();
});

it('installs only the four real draft domains without I/O or changing readiness and preserves canonical identities', function () {
    $adapters = app(OperationAdapters::class);
    $policies = app(McpOperationPolicies::class);
    $previews = app(ApprovalPreviewContracts::class);
    $schemas = app(OperationSchemaRegistry::class);
    $configuration = hash('sha256', serialize(config('mcp')));
    $routes = app('router')->getRoutes()->getRoutes();
    $queries = [];
    $events = 0;
    DB::listen(function (QueryExecuted $query) use (&$queries) {
        $queries[] = $query->sql;
    });
    Event::listen(FormSaved::class, function () use (&$events) {
        $events++;
    });

    $tools = (new DraftAuthoringModule())->register($this->app);

    expect($tools)->toHaveCount(4)->and(array_is_list($tools))->toBeTrue()
        ->and(array_map(fn (McpOperationTool $tool) => $tool->adapter()->operationId(), $tools))->toBe(AuthoringSchemas::OPERATIONS)
        ->and(app(OperationAdapters::class))->toBe($adapters)
        ->and(app(McpOperationPolicies::class))->toBe($policies)
        ->and(app(ApprovalPreviewContracts::class))->toBe($previews)
        ->and(app(OperationSchemaRegistry::class))->toBe($schemas)
        ->and(hash('sha256', serialize(config('mcp'))))->toBe($configuration)
        ->and(app('router')->getRoutes()->getRoutes())->toBe($routes)
        ->and($queries)->toBe([])
        ->and($events)->toBe(0);
    Queue::assertNothingPushed();
    Mail::assertNothingSent();
    Http::assertNothingSent();

    foreach ($tools as $tool) {
        $id = $tool->adapter()->operationId();
        expect($tool)->toBeInstanceOf(DraftAuthoringTool::class)
            ->and($tool->adapter())->toBe($adapters->get($id, 1))
            ->and($tool->policy())->toBe($policies->forOperation($id))
            ->and($tool->resultSchema())->toBe($schemas->get($id)->output)
            ->and($tool->policy() instanceof McpExecutionPolicy)->toBeTrue()
            ->and($tool->ready())->toBeFalse();
        foreach ([
            'adapters' => $adapters, 'policies' => $policies, 'previews' => $previews,
            'schemas' => $schemas, 'preview' => $previews->forOperation($id, 1),
        ] as $property => $expected) {
            expect((new ReflectionProperty($tool, $property))->getValue($tool))->toBe($expected);
        }
    }
    foreach (['operations.status', 'operations.result', 'operations.cancel', 'submissions.export'] as $id) {
        expect($adapters->has($id, 1))->toBeFalse()
            ->and($policies->has($id))->toBeFalse()
            ->and($previews->has($id, 1))->toBeFalse();
    }
});

it('rejects every duplicate before installing any part of the batch', function (string $registry, string $occupied) {
    $adapters = app(OperationAdapters::class);
    $policies = app(McpOperationPolicies::class);
    $previews = app(ApprovalPreviewContracts::class);
    $existing = match ($registry) {
        'adapters' => app()->makeWith(DraftAuthoringAdapter::class, ['operation' => $occupied]),
        'policies' => app(DraftAuthoringPolicy::class),
        'previews' => new AuthoringPreviewContract($occupied),
    };
    match ($registry) {
        'adapters' => $adapters->register($existing),
        'policies' => $policies->register($occupied, $existing),
        'previews' => $previews->register($existing),
    };
    $failure = match ($registry) {
        'adapters' => OperationException::class,
        'policies' => LogicException::class,
        'previews' => InvalidArgumentException::class,
    };

    expect(fn () => (new DraftAuthoringModule())->register($this->app))->toThrow($failure);

    foreach (AuthoringSchemas::OPERATIONS as $id) {
        expect($adapters->has($id, 1))->toBe($registry === 'adapters' && $id === $occupied)
            ->and($policies->has($id))->toBe($registry === 'policies' && $id === $occupied)
            ->and($previews->has($id, 1))->toBe($registry === 'previews' && $id === $occupied);
    }
    expect(match ($registry) {
        'adapters' => $adapters->get($occupied, 1),
        'policies' => $policies->forOperation($occupied),
        'previews' => $previews->forOperation($occupied, 1),
    })->toBe($existing);
    expect(app(OperationAdapters::class))->toBe($adapters)
        ->and(app(McpOperationPolicies::class))->toBe($policies)
        ->and(app(ApprovalPreviewContracts::class))->toBe($previews);
})->with(['adapters', 'policies', 'previews'])->with(AuthoringSchemas::OPERATIONS);

it('rejects missing transient and wrongly typed canonical dependencies without domain construction', function (string $class, string $defect) {
    $adapters = app(OperationAdapters::class);
    $policies = app(McpOperationPolicies::class);
    $previews = app(ApprovalPreviewContracts::class);
    $dependency = app($class);
    unset($this->app[$class]);
    if ($defect === 'transient') {
        $this->app->bind($class, fn () => clone $dependency);
    } elseif ($defect === 'wrong type') {
        $this->app->instance($class, new stdClass());
    }
    $built = 0;
    $this->app->bind(DraftAuthoringAdapter::class, function () use (&$built) {
        $built++;
        throw new RuntimeException('Domain construction must not occur.');
    });

    expect(fn () => (new DraftAuthoringModule())->register($this->app))->toThrow(LogicException::class);

    expect($built)->toBe(0);
    foreach (AuthoringSchemas::OPERATIONS as $id) {
        expect($adapters->has($id, 1))->toBeFalse()
            ->and($policies->has($id))->toBeFalse()
            ->and($previews->has($id, 1))->toBeFalse();
    }
})->with([
    OperationAdapters::class, McpOperationPolicies::class,
    ApprovalPreviewContracts::class, OperationSchemaRegistry::class,
])->with(['missing', 'transient', 'wrong type']);

it('uses only the container contract for the non-static dependency-free registration seam', function () {
    $container = Mockery::mock(ContainerContract::class);
    $container->shouldReceive('bound')->andReturnUsing(fn (string $class) => $this->app->bound($class));
    $container->shouldReceive('make')->andReturnUsing(
        fn (string $class, array $parameters = []) => $this->app->make($class, $parameters),
    );

    $tools = (new DraftAuthoringModule())->register($container);

    expect($tools)->toHaveCount(4)
        ->and((new ReflectionClass(DraftAuthoringModule::class))->getConstructor())->toBeNull()
        ->and((new ReflectionMethod(DraftAuthoringModule::class, 'register'))->isStatic())->toBeFalse();
    foreach ($tools as $tool) {
        expect(app(OperationAdapters::class)->get($tool->adapter()->operationId(), 1))->toBe($tool->adapter())
            ->and(app(McpOperationPolicies::class)->forOperation($tool->adapter()->operationId()))->toBe($tool->policy());
    }
});

it('constructs all real candidates before any canonical registry mutation', function () {
    $built = 0;
    $this->app->bind(DraftAuthoringPolicy::class, function (Container $container) use (&$built) {
        $built++;
        if ($built === 4) {
            throw new RuntimeException('Synthetic final candidate dependency failure.');
        }

        return $container->build(DraftAuthoringPolicy::class);
    });

    expect(fn () => (new DraftAuthoringModule())->register($this->app))
        ->toThrow(RuntimeException::class, 'Synthetic final candidate dependency failure.');

    expect($built)->toBe(4);
    foreach (AuthoringSchemas::OPERATIONS as $id) {
        expect(app(OperationAdapters::class)->has($id, 1))->toBeFalse()
            ->and(app(McpOperationPolicies::class)->has($id))->toBeFalse()
            ->and(app(ApprovalPreviewContracts::class)->has($id, 1))->toBeFalse();
    }
});

it('rejects a correctly typed adapter built for a different operation before installation', function () {
    $wrong = app()->makeWith(DraftAuthoringAdapter::class, ['operation' => 'forms.logic.draft']);
    $this->app->bind(DraftAuthoringAdapter::class, fn () => $wrong);

    expect(fn () => (new DraftAuthoringModule())->register($this->app))
        ->toThrow(LogicException::class, 'Draft authoring requires exact operation identities and versions.');

    foreach (AuthoringSchemas::OPERATIONS as $id) {
        expect(app(OperationAdapters::class)->has($id, 1))->toBeFalse()
            ->and(app(McpOperationPolicies::class)->has($id))->toBeFalse()
            ->and(app(ApprovalPreviewContracts::class)->has($id, 1))->toBeFalse();
    }
});

it('rejects rebinding canonical dependencies during candidate construction', function () {
    $original = app(ApprovalPreviewContracts::class);
    $replacement = new ApprovalPreviewContracts();
    $built = 0;
    $this->app->bind(DraftAuthoringPolicy::class, function (Container $container) use (&$built, $replacement) {
        $built++;
        if ($built === 4) {
            $container->instance(ApprovalPreviewContracts::class, $replacement);
        }

        return $container->build(DraftAuthoringPolicy::class);
    });

    expect(fn () => (new DraftAuthoringModule())->register($this->app))
        ->toThrow(LogicException::class, 'Draft authoring dependencies cannot change during construction.');

    expect($built)->toBe(4);
    foreach (AuthoringSchemas::OPERATIONS as $id) {
        expect(app(OperationAdapters::class)->has($id, 1))->toBeFalse()
            ->and(app(McpOperationPolicies::class)->has($id))->toBeFalse()
            ->and($original->has($id, 1))->toBeFalse()
            ->and($replacement->has($id, 1))->toBeFalse();
    }
});

it('preserves unrelated prebound policies and rejects reinstalling already composed tools', function () {
    $policy = app(OperationRecordPolicy::class);
    app(McpOperationPolicies::class)->register('operations.status', $policy);
    $module = new DraftAuthoringModule();
    $tools = $module->register($this->app);

    expect(fn () => $module->register($this->app))->toThrow(OperationException::class);

    expect(app(McpOperationPolicies::class)->forOperation('operations.status'))->toBe($policy)
        ->and(app(McpOperationPolicies::class)->has('operations.result'))->toBeFalse()
        ->and(app(McpOperationPolicies::class)->has('operations.cancel'))->toBeFalse();
    foreach ($tools as $tool) {
        expect(app(OperationAdapters::class)->get($tool->adapter()->operationId(), 1))->toBe($tool->adapter())
            ->and(app(McpOperationPolicies::class)->forOperation($tool->adapter()->operationId()))->toBe($tool->policy());
    }
});
