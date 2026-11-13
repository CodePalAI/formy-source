<?php

use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Projections\Lifecycle\TrashResult;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashPreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Tests\Helpers\McpSafeFixtures as F;
use Tests\TestCase;

uses(TestCase::class);

function mcpTrashContractFixture(): array
{
    $input = (object) [
        'variant' => 'single', 'workspace_id' => 12,
        'targets' => [(object) ['form_id' => 42, 'expected_revision' => 7]],
        'idempotency_key' => F::UUID,
    ];
    $preview = (object) [
        'kind' => 'form_lifecycle', 'version' => 1,
        'operation_type' => TrashSchemas::OPERATION, 'operation_version' => 1, 'variant' => 'single',
        'targets' => [(object) [
            'workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7,
            'title' => 'Schema fixture', 'visibility' => 'draft', 'transition' => 'trash',
        ]],
        'counts' => (object) ['targets' => 1, 'changes' => 1, 'unchanged' => 0],
        'consequences' => [
            'hides_forms', 'prevents_new_submissions',
            'preserves_submissions_and_versions', 'does_not_recall_prior_deliveries',
        ],
        'cost' => (object) ['kind' => 'not_applicable'], 'quota' => [], 'effect' => 'not_executed',
    ];
    $proposal = new SemanticProposal(
        1,
        [(object) ['type' => 'form', 'id' => 42, 'workspace_id' => 12, 'revision' => 7]],
        [(object) ['form_id' => 42, 'field_ids' => ['field-1', 'repeater::archived']]],
        [],
        [],
        null,
        null,
        (object) [],
        (object) ['preview' => json_decode(JsonValue::canonical($preview), flags: JSON_THROW_ON_ERROR)],
        [],
    );
    $result = (object) [
        'kind' => 'form_lifecycle_result', 'version' => 1,
        'operation_type' => TrashSchemas::OPERATION, 'operation_version' => 1, 'variant' => 'single',
        'items' => [(object) [
            'workspace_id' => 12, 'form_id' => 42, 'previous_revision' => 7,
            'revision' => 8, 'etag' => '"form-42-v8"', 'outcome' => 'trashed',
        ]],
        'counts' => (object) ['targets' => 1, 'changes' => 1, 'unchanged' => 0],
        'effect' => 'committed',
    ];

    return [$input, $proposal, $preview, $result];
}

beforeEach(function () {
    $this->trashPreviews = new ApprovalPreviewContracts();
    $this->trashPreviews->register(new TrashPreviewContract());
    $registry = F::registry();
    $this->trashValidator = new SafeContractValidator($registry);
    $this->trashEnvelope = new ResultEnvelope($registry, $this->trashValidator);
});

it('binds closed native preview and result values to the frozen proposal without a generic authoring receipt', function () {
    [$input, $proposal, $preview, $result] = mcpTrashContractFixture();
    expect($this->trashPreviews->validate(TrashSchemas::OPERATION, 1, $proposal, $preview))->toEqual($preview)->not->toBe($preview)
        ->and((new TrashResult())->validate($result, $proposal))->toEqual($result)->not->toBe($result)
        ->and($this->trashEnvelope->make(TrashSchemas::OPERATION, 'saved', $result, arguments: $input)->data)->toEqual($result)
        ->and(get_object_vars($result))->not->toHaveKeys(['idempotency_key', 'changed_field_ids', 'approval_id']);
});

it('normalizes an exact bounded target set without mutating caller arguments', function () {
    [$input] = mcpTrashContractFixture();
    $input->variant = 'trash';
    array_unshift($input->targets, (object) ['form_id' => 43, 'expected_revision' => 9]);
    $normalized = $this->trashValidator->input(TrashSchemas::OPERATION, $input);
    expect(array_column($normalized->targets, 'form_id'))->toBe([42, 43])
        ->and(array_column($input->targets, 'form_id'))->toBe([43, 42]);
    $input->targets[] = clone $input->targets[0];
    expect(fn () => $this->trashValidator->input(TrashSchemas::OPERATION, $input))->toThrow(ContractViolation::class);
});

it('rejects unknown or misleading lifecycle preview facts even when copied into proposal changes', function (Closure $change) {
    [, $proposal, $preview] = mcpTrashContractFixture();
    $change($preview);
    $proposal->changes->preview = json_decode(JsonValue::canonical($preview), flags: JSON_THROW_ON_ERROR);
    expect(fn () => $this->trashPreviews->validate(TrashSchemas::OPERATION, 1, $proposal, $preview))
        ->toThrow(OperationException::class);
})->with([
    'unknown kind' => [static fn ($value) => $value->kind = 'form_authoring'],
    'unknown version' => [static fn ($value) => $value->version = 2],
    'wrong operation' => [static fn ($value) => $value->operation_type = 'forms.purge'],
    'unknown root' => [static fn ($value) => $value->password = 'private-canary'],
    'unknown target' => [static fn ($value) => $value->targets[0]->secret = 'private-canary'],
    'wrong form' => [static fn ($value) => $value->targets[0]->form_id = 43],
    'wrong workspace' => [static fn ($value) => $value->targets[0]->workspace_id = 13],
    'wrong revision' => [static fn ($value) => $value->targets[0]->expected_revision = 8],
    'wrong transition' => [static fn ($value) => $value->targets[0]->transition = 'purge'],
    'omitted target' => [static fn ($value) => $value->targets = []],
    'duplicate target' => [static fn ($value) => $value->targets[] = clone $value->targets[0]],
    'wrong count' => [static fn ($value) => $value->counts->changes = 0],
    'false no-op' => [static fn ($value) => $value->consequences = ['no_change']],
    'omitted consequence' => [static fn ($value) => $value->consequences = ['hides_forms']],
    'fake cost' => [static fn ($value) => $value->cost = (object) ['kind' => 'money', 'amount_minor' => 0]],
    'fake quota' => [static fn ($value) => $value->quota = [(object) []]],
    'already executed' => [static fn ($value) => $value->effect = 'committed'],
]);

it('rejects result scope revision count outcome and ETag lies', function (Closure $change) {
    [$input, $proposal, , $result] = mcpTrashContractFixture();
    $change($result);
    expect(fn () => (new TrashResult())->validate($result, $proposal))->toThrow(ContractViolation::class)
        ->and(fn () => $this->trashEnvelope->make(TrashSchemas::OPERATION, 'saved', $result, arguments: $input))
        ->toThrow(ContractViolation::class);
})->with([
    'wrong kind' => [static fn ($value) => $value->kind = 'form_authoring'],
    'wrong operation' => [static fn ($value) => $value->operation_type = 'forms.restore'],
    'wrong version' => [static fn ($value) => $value->operation_version = 2],
    'extra data' => [static fn ($value) => $value->items[0]->properties = []],
    'wrong workspace' => [static fn ($value) => $value->items[0]->workspace_id = 13],
    'wrong form' => [static fn ($value) => $value->items[0]->form_id = 43],
    'wrong previous revision' => [static fn ($value) => $value->items[0]->previous_revision = 6],
    'wrong revision' => [static fn ($value) => $value->items[0]->revision = 9],
    'weak ETag' => [static fn ($value) => $value->items[0]->etag = 'W/"form-42-v8"'],
    'other ETag' => [static fn ($value) => $value->items[0]->etag = '"form-43-v8"'],
    'wrong outcome' => [static fn ($value) => $value->items[0]->outcome = 'already_trashed'],
    'wrong count' => [static fn ($value) => $value->counts->changes = 0],
    'duplicate result' => [static fn ($value) => $value->items[] = clone $value->items[0]],
    'pending effect' => [static fn ($value) => $value->effect = 'not_executed'],
]);

it('keeps unchanged results explicit and refuses read or invented approval states for a mutation', function () {
    [$input, $proposal, $preview, $result] = mcpTrashContractFixture();
    $preview->targets[0]->transition = 'no_op';
    $preview->counts->changes = 0;
    $preview->counts->unchanged = 1;
    $preview->consequences = ['no_change'];
    $proposal->changes->preview = $preview;
    $result->items[0]->revision = 7;
    $result->items[0]->etag = '"form-42-v7"';
    $result->items[0]->outcome = 'already_trashed';
    $result->counts->changes = 0;
    $result->counts->unchanged = 1;
    expect((new TrashResult())->validate($result, $proposal))->toEqual($result)
        ->and($this->trashEnvelope->make(TrashSchemas::OPERATION, 'unchanged', $result, arguments: $input)->state)->toBe('unchanged');
    foreach (['saved', 'read', 'awaiting_approval'] as $state) {
        expect(fn () => $this->trashEnvelope->make(TrashSchemas::OPERATION, $state, $result, arguments: $input))
            ->toThrow(ContractViolation::class);
    }
});

it('binds historical success to the original input rather than a newer observed form revision', function () {
    [$input, , , $result] = mcpTrashContractFixture();
    expect($this->trashEnvelope->make(TrashSchemas::OPERATION, 'saved', $result, arguments: $input)->data->items[0]->revision)->toBe(8);
    $input->targets[0]->expected_revision = 9;
    expect(fn () => $this->trashEnvelope->make(TrashSchemas::OPERATION, 'saved', $result, arguments: $input))
        ->toThrow(ContractViolation::class);
});

it('does not substitute another valid preview for the frozen approved value', function () {
    [, $proposal, $preview] = mcpTrashContractFixture();
    $preview->targets[0]->title = 'Different frozen identity';
    expect(fn () => $this->trashPreviews->validate(TrashSchemas::OPERATION, 1, $proposal, $preview))
        ->toThrow(OperationException::class);
    $proposal->changes->preview = $preview;
    $fieldScope = $proposal->fields[0];
    $fieldScope->field_ids[] = 'field-1';
    expect(fn () => $this->trashPreviews->validate(TrashSchemas::OPERATION, 1, $proposal, $preview))
        ->toThrow(OperationException::class);
});

it('documents every canonical lifecycle variant without treating native routes as MCP coverage', function () {
    $document = file_get_contents(base_path('../docs/development/mcp-form-lifecycle.mdx'));
    $rows = explode("\n", $document);
    foreach (OperationRegistry::application()->all() as $operation) {
        if ($operation->owner !== 'mcp-form-lifecycle'
            && ! in_array($operation->id, ['forms.create', 'forms.availability'], true)) {
            continue;
        }
        $row = collect($rows)->first(fn (string $line) => str_starts_with($line, '| `'.$operation->id.'` |'));
        expect($row)->not->toBeNull();
        foreach ($operation->variants as $variant) {
            expect($row)->toContain('`'.$variant.'`');
        }
    }
    expect($document)->toContain(
        'Conditional readiness',
        'Not implemented',
        'No default flag, native generation or additional lifecycle profile is enabled',
    );
});
