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

function mcpPublishContractFixture(string $visibility = 'draft'): array
{
    $input = (object) [
        'variant' => 'publish', 'workspace_id' => 12,
        'targets' => [(object) ['form_id' => 42, 'expected_revision' => 7]],
        'idempotency_key' => F::UUID,
    ];
    $preview = (object) [
        'kind' => 'form_lifecycle', 'version' => 1,
        'operation_type' => UnpublishSchemas::OPERATION, 'operation_version' => 1, 'variant' => 'publish',
        'targets' => [(object) [
            'workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7,
            'title' => 'Schema fixture', 'visibility' => $visibility, 'transition' => 'publish',
        ]],
        'counts' => (object) ['targets' => 1, 'changes' => 1, 'unchanged' => 0],
        'consequences' => UnpublishSchemas::consequences('publish', true),
        'cost' => (object) ['kind' => 'not_applicable'], 'quota' => [], 'effect' => 'not_executed',
    ];
    $proposal = new SemanticProposal(
        1,
        [(object) ['type' => 'form', 'id' => 42, 'workspace_id' => 12, 'revision' => 7]],
        [(object) ['form_id' => 42, 'field_ids' => ['field-1']]],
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
        'operation_type' => UnpublishSchemas::OPERATION, 'operation_version' => 1, 'variant' => 'publish',
        'observation' => 'recorded',
        'items' => [(object) [
            'workspace_id' => 12, 'form_id' => 42, 'previous_revision' => 7,
            'revision' => 8, 'etag' => '"form-42-v8"', 'outcome' => 'published',
        ]],
        'counts' => (object) ['targets' => 1, 'changes' => 1, 'unchanged' => 0],
        'effect' => 'committed',
    ];

    return [$input, $proposal, $preview, $result];
}

beforeEach(function () {
    $this->publishPreviews = new ApprovalPreviewContracts();
    $this->publishPreviews->register(new UnpublishPreviewContract());
    $registry = F::registry();
    $this->publishValidator = new SafeContractValidator($registry);
    $this->publishEnvelope = new ResultEnvelope($registry, $this->publishValidator);
});

it('admits both catalogue visibility variants and nothing wider', function () {
    [$input] = mcpPublishContractFixture();
    expect(UnpublishSchemas::variants())->toBe(['publish', 'draft'])
        ->and($this->publishValidator->input(UnpublishSchemas::OPERATION, $input)->variant)->toBe('publish');
    foreach (['public', 'closed', 'published', 'trash', 'restore'] as $variant) {
        $input->variant = $variant;
        expect(fn () => $this->publishValidator->input(UnpublishSchemas::OPERATION, $input))->toThrow(ContractViolation::class);
    }
});

it('binds an exact publish preview and result for a draft or closed form', function (string $visibility) {
    [$input, $proposal, $preview, $result] = mcpPublishContractFixture($visibility);
    expect($this->publishPreviews->validate(UnpublishSchemas::OPERATION, 1, $proposal, $preview))->toEqual($preview)
        ->and((new UnpublishResult())->validate($result, $proposal))->toEqual($result)
        ->and($this->publishEnvelope->make(UnpublishSchemas::OPERATION, 'saved', $result, arguments: $input)->data)->toEqual($result)
        ->and($preview->consequences)->toBe([
            'public_form_and_links_available',
            'responses_run_integrations_and_notifications',
            'counts_toward_active_form_limit',
            'requires_verified_email',
            'first_publication_follows_native_publishing',
            'normal_platform_safety_checks',
        ]);
})->with(['draft', 'closed']);

it('rejects a publish preview that misstates the transition consequences or variant', function (Closure $change) {
    [, $proposal, $preview] = mcpPublishContractFixture();
    $change($preview);
    $proposal->changes->preview = json_decode(JsonValue::canonical($preview), flags: JSON_THROW_ON_ERROR);
    expect(fn () => $this->publishPreviews->validate(UnpublishSchemas::OPERATION, 1, $proposal, $preview))
        ->toThrow(OperationException::class);
})->with([
    'unpublish transition' => [static fn ($value) => $value->targets[0]->transition = 'unpublish'],
    'draft variant over publish transitions' => [static fn ($value) => $value->variant = 'draft'],
    'unpublish consequences' => [static fn ($value) => $value->consequences = UnpublishSchemas::consequences('draft', true)],
    'false no-op' => [static fn ($value) => $value->targets[0]->transition = 'no_op'],
    'false change of a public form' => [static fn ($value) => $value->targets[0]->visibility = 'public'],
    'omitted verification' => [static fn ($value) => $value->consequences = array_values(array_diff($value->consequences, ['requires_verified_email']))],
    'omitted active-form limit' => [static fn ($value) => $value->consequences = array_values(array_diff($value->consequences, ['counts_toward_active_form_limit']))],
    'reordered consequences' => [static fn ($value) => $value->consequences = array_reverse($value->consequences)],
    'no change claimed' => [static fn ($value) => $value->consequences = ['no_change']],
    'fake quota' => [static fn ($value) => $value->quota = [(object) []]],
    'fake cost' => [static fn ($value) => $value->cost = (object) ['kind' => 'money', 'amount_minor' => 0]],
    'already executed' => [static fn ($value) => $value->effect = 'committed'],
]);

it('rejects a publish result that misstates its outcome revision or variant', function (Closure $change) {
    [$input, $proposal, , $result] = mcpPublishContractFixture();
    $change($result);
    expect(fn () => (new UnpublishResult())->validate($result, $proposal))->toThrow(ContractViolation::class)
        ->and(fn () => $this->publishEnvelope->make(UnpublishSchemas::OPERATION, 'saved', $result, arguments: $input))
        ->toThrow(ContractViolation::class);
})->with([
    'unpublished outcome' => [static fn ($value) => $value->items[0]->outcome = 'unpublished'],
    'already public outcome' => [static fn ($value) => $value->items[0]->outcome = 'already_public'],
    'draft variant' => [static fn ($value) => $value->variant = 'draft'],
    'unchanged revision' => [static fn ($value) => $value->items[0]->revision = 7],
    'wrong ETag' => [static fn ($value) => $value->items[0]->etag = '"form-42-v7"'],
    'present visibility' => [static fn ($value) => $value->items[0]->visibility = 'public'],
    'wrong count' => [static fn ($value) => $value->counts->changes = 0],
]);

it('binds an already-public target to a no-op that keeps its revision', function () {
    [$input, $proposal, $preview, $result] = mcpPublishContractFixture('public');
    $preview->targets[0]->transition = 'no_op';
    $preview->counts->changes = 0;
    $preview->counts->unchanged = 1;
    $preview->consequences = ['no_change'];
    $proposal->changes->preview = $preview;
    $result->items[0]->revision = 7;
    $result->items[0]->etag = '"form-42-v7"';
    $result->items[0]->outcome = 'already_public';
    $result->counts->changes = 0;
    $result->counts->unchanged = 1;
    expect($this->publishPreviews->validate(UnpublishSchemas::OPERATION, 1, $proposal, $preview))->toEqual($preview)
        ->and((new UnpublishResult())->validate($result, $proposal))->toEqual($result)
        ->and($this->publishEnvelope->make(UnpublishSchemas::OPERATION, 'unchanged', $result, arguments: $input)->state)
        ->toBe('unchanged');
    $result->items[0]->outcome = 'already_draft';
    expect(fn () => (new UnpublishResult())->validate($result, $proposal))->toThrow(ContractViolation::class);
});

it('does not bind a recorded publish outcome to unpublish arguments', function () {
    [$input, , , $result] = mcpPublishContractFixture();
    $input->variant = 'draft';
    expect(fn () => $this->publishEnvelope->make(UnpublishSchemas::OPERATION, 'saved', $result, arguments: $input))
        ->toThrow(ContractViolation::class);
});
