<?php

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Runtime\McpReadAdapter;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Runtime\McpReadResult;
use App\Service\Mcp\Schemas\CoreSchemas;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\OperationSchema;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use Tests\Helpers\McpContractSources;

function runtimeMetadataAdapter(McpReadOperation $operation): McpReadAdapter
{
    return new class ($operation) implements McpReadAdapter {
        public function __construct(private readonly McpReadOperation $id)
        {
        }

        public function operation(): McpReadOperation
        {
            return $this->id;
        }

        public function ready(): bool
        {
            return true;
        }

        public function discoverable(McpCredentialContext $credential): bool
        {
            throw new LogicException('The metadata fixture cannot authorize discovery.');
        }

        public function authorize(McpCredentialContext $credential, stdClass $arguments): McpOperationAuthorization
        {
            throw new LogicException('The metadata fixture cannot authorize an operation.');
        }

        public function read(McpCredentialContext $credential, stdClass $arguments, McpOperationAuthorization $authorization): McpReadResult
        {
            throw new LogicException('The metadata fixture cannot execute an operation.');
        }
    };
}

beforeEach(function () {
    $this->operations = McpContractSources::registry();
    $root = McpContractSources::root().'/api/resources';
    $this->schemas = OperationSchemaRegistry::fromDirectories($root.'/mcp', $root.'/data/forms');
    $this->contracts = new SafeContractValidator($this->schemas);
});

it('does not create bindings from reserved enum cases or schemas alone', function () {
    $registry = new McpReadRegistry($this->operations, $this->schemas, $this->contracts, []);
    expect($registry->all())->toBe([])
        ->and(McpReadOperation::Submissions->paginated())->toBeTrue()
        ->and(McpReadOperation::Submission->paginated())->toBeFalse()
        ->and(McpReadOperation::Analytics->paginated())->toBeFalse()
        ->and(McpReadOperation::Artifact->paginated())->toBeFalse();
});

it('permits an explicit closed artifact metadata binding without installing an artifact handler', function () {
    $registry = new McpReadRegistry($this->operations, $this->schemas, $this->contracts, [
        runtimeMetadataAdapter(McpReadOperation::Artifact),
    ]);
    expect(array_keys($registry->all()))->toBe(['artifacts.redeem']);
});

it('requires the dedicated codec independently of an extra paginated adapters readiness claim', function () {
    $adapters = [runtimeMetadataAdapter(McpReadOperation::Submissions), runtimeMetadataAdapter(McpReadOperation::Submission)];
    $without = new McpReadRegistry($this->operations, $this->schemas, $this->contracts, $adapters);
    expect(array_keys($without->all()))->toBe(['submissions.detail']);
    $with = new McpReadRegistry($this->operations, $this->schemas, $this->contracts, $adapters, new CursorCodec(str_repeat('k', 32), static fn (): int => 100));
    expect(array_keys($with->all()))->toBe(['submissions.detail', 'submissions.query']);
});

it('rejects duplicate adapter IDs even when their paginated dependency is unavailable', function () {
    $adapter = runtimeMetadataAdapter(McpReadOperation::Submissions);
    expect(fn () => new McpReadRegistry($this->operations, $this->schemas, $this->contracts, [$adapter, $adapter]))
        ->toThrow(LogicException::class);
});

it('rejects untyped or keyed additional adapter collections', function (array $adapters) {
    expect(fn () => new McpReadRegistry($this->operations, $this->schemas, $this->contracts, $adapters))
        ->toThrow(LogicException::class);
})->with([[[(object) []]], [['module' => null]]]);

it('rejects mismatched schema identities versions variants and read shapes', function (string $mismatch) {
    $schemas = $this->schemas->all();
    $base = $schemas['context.current'];
    $schemas['context.current'] = match ($mismatch) {
        'identity' => $schemas['forms.read'],
        'version' => new OperationSchema($base->operationId, $base->version + 1, $base->input, ['read' => CoreSchemas::context()], $base->variants),
        'variant' => new OperationSchema($base->operationId, $base->version, $base->input, ['read' => CoreSchemas::context()], ['unqualified']),
        'state' => new OperationSchema($base->operationId, $base->version, $base->input, ['saved' => CoreSchemas::context()], $base->variants),
        'input' => new OperationSchema($base->operationId, $base->version, ValueSchema::list($base->input, 1), ['read' => CoreSchemas::context()], $base->variants),
    };
    (new ReflectionProperty($this->schemas, 'schemas'))->setValue($this->schemas, $schemas);
    expect(fn () => new McpReadRegistry($this->operations, $this->schemas, $this->contracts, [runtimeMetadataAdapter(McpReadOperation::Context)]))
        ->toThrow(LogicException::class);
})->with(['identity', 'version', 'variant', 'state', 'input']);

it('omits a missing executable schema rather than manufacturing a handler contract', function () {
    $schemas = $this->schemas->all();
    unset($schemas['context.current']);
    (new ReflectionProperty($this->schemas, 'schemas'))->setValue($this->schemas, $schemas);
    $registry = new McpReadRegistry($this->operations, $this->schemas, $this->contracts, [runtimeMetadataAdapter(McpReadOperation::Context)]);
    expect($registry->all())->toBe([]);
});

it('rejects noncanonical operation bindings instead of borrowing another operations classification', function () {
    $operations = $this->operations->all();
    $operations['context.current'] = $operations['forms.fields.draft'];
    (new ReflectionProperty($this->operations, 'operations'))->setValue($this->operations, $operations);
    expect(fn () => new McpReadRegistry($this->operations, $this->schemas, $this->contracts, [runtimeMetadataAdapter(McpReadOperation::Context)]))
        ->toThrow(LogicException::class);
});

it('rejects otherwise valid read contracts with provider or durable-job effects', function (string $effect) {
    $manifest = $this->operations->manifest();
    foreach ($manifest['operations'] as &$operation) {
        if ($operation['id'] === 'context.current') {
            $operation['semantics'][$effect] = $effect === 'provider' ? 'read' : 'durable';
        }
    }
    unset($operation);
    $operations = App\Service\Mcp\Contracts\OperationRegistry::fromArray($manifest);
    expect(fn () => new McpReadRegistry($operations, $this->schemas, $this->contracts, [runtimeMetadataAdapter(McpReadOperation::Context)]))
        ->toThrow(LogicException::class);
})->with(['provider', 'job']);
