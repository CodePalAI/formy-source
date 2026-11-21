<?php

use App\Mcp\Tools\LedgerOperationTool;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Runtime\McpApprovalContinuation;
use App\Service\Mcp\Runtime\McpOperationTool;
use App\Service\Mcp\Runtime\McpOperationToolRegistry;
use App\Service\Mcp\Schemas\Authoring\AuthoringPreviewContract;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ValueSchema;
use Tests\Helpers\McpContractSources;
use Tests\Helpers\McpSafeFixtures as F;
use Tests\TestCase;

uses(TestCase::class);

function mcpRegistryTool(string $id = 'forms.fields.draft', bool $ready = true, bool $durable = true, bool $executionPolicy = true): McpOperationTool
{
    $adapter = Mockery::mock($durable ? DurableOperationAdapter::class : OperationAdapter::class);
    $adapter->shouldReceive('operationId')->andReturn($id);
    $adapter->shouldReceive('version')->andReturn(1);
    $policy = Mockery::mock($executionPolicy ? McpExecutionPolicy::class : McpOperationPolicy::class);
    $tool = Mockery::mock(McpOperationTool::class);
    $tool->shouldReceive('adapter')->andReturn($adapter);
    $tool->shouldReceive('policy')->andReturn($policy);
    $tool->shouldReceive('ready')->andReturn($ready);
    $tool->shouldReceive('description')->andReturn('A bounded test-only operation descriptor.');
    $tool->shouldReceive('resultSchema')->andReturn(F::registry()->get($id)->output);

    return $tool;
}

beforeEach(function () {
    $this->operationMetadata = McpContractSources::registry();
    $this->operationSchemas = F::registry();
    $this->operationAdapters = new OperationAdapters();
    $this->operationPolicies = new McpOperationPolicies();
    $this->operationPreviews = new ApprovalPreviewContracts();
    $this->continuations = new McpApprovalContinuation(
        'https://forms.example.test',
        'https://forms.example.test',
        static fn (): int => 1775131200,
    );
    $this->registryFor = fn (array $tools): McpOperationToolRegistry => new McpOperationToolRegistry(
        $this->operationMetadata,
        $this->operationSchemas,
        $this->operationAdapters,
        $this->operationPolicies,
        $this->operationPreviews,
        $this->continuations,
        $tools,
    );
    $this->registerDependencies = function (McpOperationTool $tool): void {
        $id = $tool->adapter()->operationId();
        $this->operationAdapters->register($tool->adapter());
        $this->operationPolicies->register($id, $tool->policy());
        $this->operationPreviews->register(new AuthoringPreviewContract($id));
    };
});

it('registers no domain implementation or authority by merely constructing exposure metadata', function () {
    $tool = mcpRegistryTool();
    $registry = ($this->registryFor)([$tool]);
    expect($registry->all())->toHaveKey('forms.fields.draft')
        ->and($registry->ready())->toBe([])
        ->and($registry->registered('forms.fields.draft', 1))->toBeNull()
        ->and($this->operationAdapters->has('forms.fields.draft', 1))->toBeFalse()
        ->and($this->operationPolicies->has('forms.fields.draft'))->toBeFalse()
        ->and($this->operationPreviews->has('forms.fields.draft', 1))->toBeFalse()
        ->and(($this->registryFor)([])->all())->toBe([]);
});

it('requires the exact adapter policy preview and reviewed v1 capability before readiness', function () {
    $tool = mcpRegistryTool();
    $registry = ($this->registryFor)([$tool]);
    $this->operationAdapters->register($tool->adapter());
    expect($registry->ready())->toBe([]);
    $this->operationPolicies->register('forms.fields.draft', $tool->policy());
    expect($registry->ready())->toBe([]);
    $this->operationPreviews->register(new AuthoringPreviewContract('forms.fields.draft'));
    expect($registry->ready())->toHaveCount(1)
        ->and($registry->registered('forms.fields.draft', 1)->adapter)->toBe($tool->adapter())
        ->and($registry->registered('forms.fields.draft', 2))->toBeNull();
});

it('never falls back from missing v1 capability to a legacy adapter or live-only policy', function (bool $durable, bool $policy) {
    $tool = mcpRegistryTool(durable: $durable, executionPolicy: $policy);
    ($this->registerDependencies)($tool);
    expect(($this->registryFor)([$tool])->ready())->toBe([]);
})->with([[false, true], [true, false], [false, false]]);

it('separates registered result shapes from current admission dependency readiness', function () {
    $tool = mcpRegistryTool(ready: false);
    ($this->registerDependencies)($tool);
    $registry = ($this->registryFor)([$tool]);
    expect($registry->ready())->toBe([])
        ->and($registry->registered('forms.fields.draft', 1))->not->toBeNull();
});

it('does not confuse equivalent-looking adapter or policy objects with actual registered identity', function (string $different) {
    $tool = mcpRegistryTool();
    $other = mcpRegistryTool();
    $this->operationAdapters->register($different === 'adapter' ? $other->adapter() : $tool->adapter());
    $this->operationPolicies->register('forms.fields.draft', $different === 'policy' ? $other->policy() : $tool->policy());
    $this->operationPreviews->register(new AuthoringPreviewContract('forms.fields.draft'));
    expect(($this->registryFor)([$tool])->ready())->toBe([]);
})->with(['adapter', 'policy']);

it('requires result-read authority explicitly in every published mutation contract', function () {
    foreach (['forms.create', 'forms.fields.draft', 'forms.settings.draft', 'forms.calculations.draft', 'forms.logic.draft', 'forms.trash', 'forms.visibility', 'submissions.export'] as $id) {
        expect($this->operationMetadata->get($id)->authorization->grants)->toContain(Grant::JobsRead);
    }
});

it('rejects duplicate untyped and non-list operation exposures', function () {
    $tool = mcpRegistryTool();
    foreach ([[$tool, $tool], [new stdClass()], ['key' => $tool]] as $tools) {
        expect(fn () => ($this->registryFor)($tools))->toThrow(LogicException::class);
    }
});

it('preserves canonical shared tool names with a closed selector rather than a generic executor', function () {
    $fields = mcpRegistryTool();
    $settings = mcpRegistryTool('forms.settings.draft');
    ($this->registerDependencies)($fields);
    ($this->registerDependencies)($settings);
    $registry = ($this->registryFor)([$settings, $fields]);
    $tool = new LedgerOperationTool($registry->ready());
    $descriptor = $tool->toArray();
    expect($descriptor['name'])->toBe('formy_apply_form_changes')
        ->and($descriptor['inputSchema']['type'])->toBe('object')
        ->and($descriptor['outputSchema']['type'])->toBe('object')
        ->and($descriptor['inputSchema']['oneOf'])->toHaveCount(2)
        ->and($descriptor['outputSchema']['oneOf'])->toHaveCount(3)
        ->and($descriptor['inputSchema']['oneOf'][0]['properties']->operation['enum'])->toBe(['forms.fields.draft'])
        ->and($descriptor['inputSchema']['oneOf'][1]['properties']->operation['enum'])->toBe(['forms.settings.draft'])
        ->and($descriptor['title'])->toBe('Edit a draft form')
        ->and($descriptor['annotations'])->toBe([
            'title' => 'Edit a draft form', 'readOnlyHint' => false, 'destructiveHint' => false, 'idempotentHint' => true, 'openWorldHint' => true,
        ]);
    expect((new LedgerOperationTool(array_reverse($registry->ready())))->toArray())->toEqual($descriptor);
});

it('removes only the validated selector from a detached native argument object', function () {
    $tool = mcpRegistryTool();
    ($this->registerDependencies)($tool);
    $group = new LedgerOperationTool(($this->registryFor)([$tool])->ready());
    $native = F::draft([(object) [
        'kind' => 'update', 'field_id' => 'name', 'patch' => (object) ['name' => 'New name', 'hidden' => false],
    ]]);
    $arguments = clone $native;
    $arguments->operation = 'forms.fields.draft';
    $selected = $group->select($arguments);
    expect($selected->binding->adapter)->toBe($tool->adapter())
        ->and($selected->arguments)->toEqual($native)->not->toBe($native)
        ->and(property_exists($selected->arguments, 'operation'))->toBeFalse()
        ->and($arguments->operation)->toBe('forms.fields.draft')
        ->and($selected->arguments->changes[0]->patch)->toBeInstanceOf(stdClass::class)
        ->and($selected->arguments->changes[0]->patch->hidden)->toBeFalse();
    $arguments->changes[0]->patch->name = 'Changed after selection';
    expect($selected->arguments->changes[0]->patch->name)->toBe('New name');
});

it('rejects absent unknown unregistered and shape-confused operation selectors', function (string $defect) {
    $tool = mcpRegistryTool();
    ($this->registerDependencies)($tool);
    $group = new LedgerOperationTool(($this->registryFor)([$tool])->ready());
    $arguments = F::draft([(object) ['kind' => 'remove', 'field_id' => 'name']]);
    $arguments->operation = 'forms.fields.draft';
    if ($defect === 'missing') {
        unset($arguments->operation);
    } else {
        match ($defect) {
            'null' => $arguments->operation = null,
            'unknown' => $arguments->operation = 'execute.arbitrary',
            'unregistered' => $arguments->operation = 'forms.settings.draft',
            'live' => $arguments->operation = 'forms.fields.live',
            'wrong-type' => $arguments->operation = ['forms.fields.draft'],
            'unknown-key' => $arguments->approved = true,
            'invalid-idempotency' => $arguments->idempotency_key = 'replace-on-every-retry',
            'float-id' => $arguments->form_id = 42.0,
            'object-list' => $arguments->changes = new stdClass(),
        };
    }
    expect(fn () => $group->select($arguments))->toThrow(ContractViolation::class);
})->with(['missing', 'null', 'unknown', 'unregistered', 'live', 'wrong-type', 'unknown-key', 'invalid-idempotency', 'float-id', 'object-list']);

it('preserves explicitly empty and false native setting values', function () {
    $tool = mcpRegistryTool('forms.settings.draft');
    ($this->registerDependencies)($tool);
    $group = new LedgerOperationTool(($this->registryFor)([$tool])->ready());
    $arguments = F::draft([
        (object) ['setting' => 'set_seo.page_description', 'value' => ''],
        (object) ['setting' => 'set_branding.uppercase_labels', 'value' => false],
    ]);
    $arguments->operation = 'forms.settings.draft';
    $selected = $group->select($arguments);
    expect($selected->arguments->changes[0]->value)->toBe('')
        ->and($selected->arguments->changes[1]->value)->toBeFalse();
});

it('rejects a changing result descriptor instead of caching request-specific output shape', function () {
    $adapter = Mockery::mock(DurableOperationAdapter::class);
    $adapter->shouldReceive('operationId')->andReturn('forms.fields.draft');
    $adapter->shouldReceive('version')->andReturn(1);
    $policy = Mockery::mock(McpExecutionPolicy::class);
    $tool = Mockery::mock(McpOperationTool::class);
    $tool->shouldReceive('adapter')->andReturn($adapter);
    $tool->shouldReceive('policy')->andReturn($policy);
    $tool->shouldReceive('description')->andReturn('A fixed test-only description.');
    $tool->shouldReceive('resultSchema')->andReturn(
        F::registry()->get('forms.fields.draft')->output,
        ValueSchema::object(['changed' => ValueSchema::boolean()]),
    );
    ($this->registerDependencies)($tool);
    expect(($this->registryFor)([$tool])->ready())->toBe([]);
});

it('rejects an empty or duplicate operation family', function () {
    $tool = mcpRegistryTool();
    ($this->registerDependencies)($tool);
    $binding = ($this->registryFor)([$tool])->ready()[0];
    expect(fn () => new LedgerOperationTool([]))->toThrow(LogicException::class)
        ->and(fn () => new LedgerOperationTool([$binding, $binding]))->toThrow(LogicException::class);
});
