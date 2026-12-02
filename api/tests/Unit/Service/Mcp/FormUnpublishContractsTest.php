<?php

use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Projections\Lifecycle\UnpublishResult;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishPreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Tests\Helpers\McpSafeFixtures as F;
use Tests\TestCase;

uses(TestCase::class);

function mcpUnpublishContractFixture(): array
{
    $input = (object) [
        'variant' => 'draft', 'workspace_id' => 12,
        'targets' => [(object) ['form_id' => 42, 'expected_revision' => 7]],
        'idempotency_key' => F::UUID,
    ];
    $preview = (object) [
        'kind' => 'form_lifecycle', 'version' => 1,
        'operation_type' => UnpublishSchemas::OPERATION, 'operation_version' => 1, 'variant' => 'draft',
        'targets' => [(object) [
            'workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7,
            'title' => 'Schema fixture', 'visibility' => 'public', 'transition' => 'unpublish',
        ]],
        'counts' => (object) ['targets' => 1, 'changes' => 1, 'unchanged' => 0],
        'consequences' => UnpublishSchemas::consequences('draft', true),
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
        'operation_type' => UnpublishSchemas::OPERATION, 'operation_version' => 1, 'variant' => 'draft',
        'observation' => 'recorded',
        'items' => [(object) [
            'workspace_id' => 12, 'form_id' => 42, 'previous_revision' => 7,
            'revision' => 8, 'etag' => '"form-42-v8"', 'outcome' => 'unpublished',
        ]],
        'counts' => (object) ['targets' => 1, 'changes' => 1, 'unchanged' => 0],
        'effect' => 'committed',
    ];

    return [$input, $proposal, $preview, $result];
}

beforeEach(function () {
    $this->unpublishPreviews = new ApprovalPreviewContracts();
    $this->unpublishPreviews->register(new UnpublishPreviewContract());
    $registry = F::registry();
    $this->unpublishValidator = new SafeContractValidator($registry);
    $this->unpublishEnvelope = new ResultEnvelope($registry, $this->unpublishValidator);
});

it('binds the exact visibility draft contract without admitting another lifecycle operation', function () {
    [$input, $proposal, $preview, $result] = mcpUnpublishContractFixture();
    expect($this->unpublishPreviews->validate(UnpublishSchemas::OPERATION, 1, $proposal, $preview))->toEqual($preview)->not->toBe($preview)
        ->and((new UnpublishResult())->validate($result, $proposal))->toEqual($result)->not->toBe($result)
        ->and($this->unpublishEnvelope->make(UnpublishSchemas::OPERATION, 'saved', $result, arguments: $input)->data)->toEqual($result)
        ->and($result->observation)->toBe('recorded');
    foreach (['public', 'closed', 'trash', 'restore', 'workspace_move'] as $variant) {
        $input->variant = $variant;
        expect(fn () => $this->unpublishValidator->input(UnpublishSchemas::OPERATION, $input))->toThrow(ContractViolation::class);
    }
});

it('normalizes only a closed bounded unique exact target set without mutating its caller', function () {
    [$input] = mcpUnpublishContractFixture();
    array_unshift($input->targets, (object) ['form_id' => 43, 'expected_revision' => 9]);
    expect(array_column($this->unpublishValidator->input(UnpublishSchemas::OPERATION, $input)->targets, 'form_id'))->toBe([42, 43])
        ->and(array_column($input->targets, 'form_id'))->toBe([43, 42]);
    $input->targets[] = clone $input->targets[0];
    expect(fn () => $this->unpublishValidator->input(UnpublishSchemas::OPERATION, $input))->toThrow(ContractViolation::class);
    $input->targets = array_map(fn ($id) => (object) ['form_id' => $id, 'expected_revision' => 1], range(1, 25));
    expect($this->unpublishValidator->input(UnpublishSchemas::OPERATION, $input)->targets)->toHaveCount(25);
    $input->targets[] = (object) ['form_id' => 26, 'expected_revision' => 1];
    expect(fn () => $this->unpublishValidator->input(UnpublishSchemas::OPERATION, $input))->toThrow(ContractViolation::class);
});

it('rejects misleading or extra preview facts even if repeated in proposal changes', function (Closure $change) {
    [, $proposal, $preview] = mcpUnpublishContractFixture();
    $change($preview);
    $proposal->changes->preview = json_decode(JsonValue::canonical($preview), flags: JSON_THROW_ON_ERROR);
    expect(fn () => $this->unpublishPreviews->validate(UnpublishSchemas::OPERATION, 1, $proposal, $preview))
        ->toThrow(OperationException::class);
})->with([
    'wrong kind' => [static fn ($value) => $value->kind = 'form_authoring'],
    'wrong operation' => [static fn ($value) => $value->operation_type = 'forms.trash'],
    'wrong version' => [static fn ($value) => $value->operation_version = 2],
    'unknown variant' => [static fn ($value) => $value->variant = 'public'],
    'publish variant over unpublish transitions' => [static fn ($value) => $value->variant = 'publish'],
    'publish transition' => [static fn ($value) => $value->targets[0]->transition = 'publish'],
    'publish consequences' => [static fn ($value) => $value->consequences = UnpublishSchemas::consequences('publish', true)],
    'unknown root' => [static fn ($value) => $value->password = 'private-canary'],
    'unknown target' => [static fn ($value) => $value->targets[0]->secret = 'private-canary'],
    'wrong form' => [static fn ($value) => $value->targets[0]->form_id = 43],
    'wrong workspace' => [static fn ($value) => $value->targets[0]->workspace_id = 13],
    'wrong revision' => [static fn ($value) => $value->targets[0]->expected_revision = 8],
    'wrong transition' => [static fn ($value) => $value->targets[0]->transition = 'trash'],
    'false no-op' => [static fn ($value) => $value->targets[0]->transition = 'no_op'],
    'false change' => [static fn ($value) => $value->targets[0]->visibility = 'draft'],
    'omitted target' => [static fn ($value) => $value->targets = []],
    'duplicate target' => [static fn ($value) => $value->targets[] = clone $value->targets[0]],
    'wrong count' => [static fn ($value) => $value->counts->changes = 0],
    'false consequences' => [static fn ($value) => $value->consequences = ['no_change']],
    'promised cancellation' => [static fn ($value) => $value->consequences = ['cancels_all_signing_requests']],
    'omitted native safety' => [static fn ($value) => array_pop($value->consequences)],
    'fake cost' => [static fn ($value) => $value->cost = (object) ['kind' => 'money', 'amount_minor' => 0]],
    'fake quota' => [static fn ($value) => $value->quota = [(object) []]],
    'already executed' => [static fn ($value) => $value->effect = 'committed'],
]);

it('rejects current-state claims and result identity revision ETag outcome or count lies', function (Closure $change) {
    [$input, $proposal, , $result] = mcpUnpublishContractFixture();
    $change($result);
    expect(fn () => (new UnpublishResult())->validate($result, $proposal))->toThrow(ContractViolation::class)
        ->and(fn () => $this->unpublishEnvelope->make(UnpublishSchemas::OPERATION, 'saved', $result, arguments: $input))
        ->toThrow(ContractViolation::class);
})->with([
    'wrong kind' => [static fn ($value) => $value->kind = 'form_authoring'],
    'wrong operation' => [static fn ($value) => $value->operation_type = 'forms.restore'],
    'wrong version' => [static fn ($value) => $value->operation_version = 2],
    'current observation' => [static fn ($value) => $value->observation = 'current'],
    'present visibility' => [static fn ($value) => $value->items[0]->visibility = 'draft'],
    'extra definition' => [static fn ($value) => $value->items[0]->properties = []],
    'wrong workspace' => [static fn ($value) => $value->items[0]->workspace_id = 13],
    'wrong form' => [static fn ($value) => $value->items[0]->form_id = 43],
    'wrong previous revision' => [static fn ($value) => $value->items[0]->previous_revision = 6],
    'wrong revision' => [static fn ($value) => $value->items[0]->revision = 9],
    'weak ETag' => [static fn ($value) => $value->items[0]->etag = 'W/"form-42-v8"'],
    'other ETag' => [static fn ($value) => $value->items[0]->etag = '"form-43-v8"'],
    'wrong outcome' => [static fn ($value) => $value->items[0]->outcome = 'already_draft'],
    'publish outcome' => [static fn ($value) => $value->items[0]->outcome = 'published'],
    'publish variant' => [static fn ($value) => $value->variant = 'publish'],
    'wrong count' => [static fn ($value) => $value->counts->changes = 0],
    'duplicate result' => [static fn ($value) => $value->items[] = clone $value->items[0]],
    'pending effect' => [static fn ($value) => $value->effect = 'not_executed'],
]);

it('binds no-op transitions to already-draft inputs and unchanged revisions', function () {
    [$input, $proposal, $preview, $result] = mcpUnpublishContractFixture();
    $preview->targets[0]->visibility = 'draft';
    $preview->targets[0]->transition = 'no_op';
    $preview->counts->changes = 0;
    $preview->counts->unchanged = 1;
    $preview->consequences = ['no_change'];
    $proposal->changes->preview = $preview;
    $result->items[0]->revision = 7;
    $result->items[0]->etag = '"form-42-v7"';
    $result->items[0]->outcome = 'already_draft';
    $result->counts->changes = 0;
    $result->counts->unchanged = 1;
    expect((new UnpublishResult())->validate($result, $proposal))->toEqual($result)
        ->and($this->unpublishEnvelope->make(UnpublishSchemas::OPERATION, 'unchanged', $result, arguments: $input)->state)
        ->toBe('unchanged');
    foreach (['saved', 'read', 'awaiting_approval'] as $state) {
        expect(fn () => $this->unpublishEnvelope->make(UnpublishSchemas::OPERATION, $state, $result, arguments: $input))
            ->toThrow(ContractViolation::class);
    }
});

it('returns a detached recorded outcome bound to its old input without rebasing to a new revision', function () {
    [$input, , , $result] = mcpUnpublishContractFixture();
    $projected = $this->unpublishEnvelope->make(UnpublishSchemas::OPERATION, 'saved', $result, arguments: $input);
    $result->items[0]->outcome = 'already_draft';
    expect($projected->data->items[0]->outcome)->toBe('unpublished')
        ->and($projected->data->items[0]->revision)->toBe(8);
    $input->targets[0]->expected_revision = 9;
    expect(fn () => $this->unpublishEnvelope->make(UnpublishSchemas::OPERATION, 'saved', $projected->data, arguments: $input))
        ->toThrow(ContractViolation::class);
});

it('rejects hidden changes and a substituted preview instead of accepting a family resemblance', function () {
    [, $proposal, $preview] = mcpUnpublishContractFixture();
    $preview->targets[0]->title = 'Different identity';
    expect(fn () => $this->unpublishPreviews->validate(UnpublishSchemas::OPERATION, 1, $proposal, $preview))
        ->toThrow(OperationException::class);
    $proposal->changes->preview = $preview;
    $proposal->changes->publish = true;
    expect(fn () => $this->unpublishPreviews->validate(UnpublishSchemas::OPERATION, 1, $proposal, $preview))
        ->toThrow(OperationException::class);
});
