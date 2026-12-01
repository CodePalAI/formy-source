<?php

use App\Service\Forms\NativeFormCreationContext;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Lifecycle\FormCreatePlan;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Projections\Lifecycle\CreateResult;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\FormsLifecycle\CreatePreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Plans\EntitlementWitness;
use Tests\Helpers\McpSafeFixtures as F;
use Tests\Helpers\McpOperationRecords as R;
use Tests\Helpers\NativeEntitlements;
use Tests\TestCase;

uses(TestCase::class);

function mcpCreateContractFixture(bool $recover = false): array
{
    $input = (object) [
        'variant' => 'blank', 'workspace_id' => 11, 'title' => 'Schema fixture', 'idempotency_key' => F::UUID,
    ];
    $preview = (object) [
        'kind' => 'form_initialization', 'version' => 1, 'operation_type' => 'forms.create',
        'operation_version' => 1, 'variant' => 'blank', 'workspace_id' => 11, 'creation_key' => F::UUID,
        'profile' => NativeFormCreationContext::PROFILE, 'mode' => $recover ? 'recover' : 'create',
        'title' => $input->title, 'cost' => (object) ['kind' => 'not_applicable'], 'quota' => [],
        'effect' => 'not_executed',
    ];
    $proposal = new SemanticProposal(
        2,
        [(object) ['type' => 'form_initialization', 'workspace_id' => 11, 'creation_key' => F::UUID]],
        [],
        [],
        [],
        null,
        null,
        (object) [],
        (object) [
            'claim_id' => F::OTHER_UUID,
            'definition' => (object) ['title' => $input->title, 'visibility' => 'draft', 'properties' => []],
            'mode' => $preview->mode, 'preview' => $preview, 'profile' => NativeFormCreationContext::PROFILE,
            'required_grants' => array_column(FormCreatePlan::GRANTS, 'value'),
            'source_operation_id' => $recover ? F::UUID : null,
            'source_result_hash' => $recover ? str_repeat('a', 64) : null,
        ],
        [],
        EntitlementWitness::fromValue(NativeEntitlements::witnessValue()),
    );
    $result = (object) [
        'kind' => 'form_creation_result', 'version' => 1, 'operation_type' => 'forms.create', 'operation_version' => 1,
        'variant' => 'blank', 'observation' => 'recorded', 'workspace_id' => 11, 'form_id' => 42,
        'initial_revision' => 1, 'initial_etag' => '"form-42-v1"', 'visibility' => 'draft',
        'outcome' => $recover ? 'recovered' : 'created', 'effect' => $recover ? 'not_reexecuted' : 'committed',
    ];

    return [$input, $proposal, $preview, $result];
}

beforeEach(function () {
    $this->creationValidator = new SafeContractValidator(F::registry());
    $this->creationEnvelope = new ResultEnvelope(F::registry(), $this->creationValidator);
    $this->creationPreviews = new ApprovalPreviewContracts();
    $this->creationPreviews->register(new CreatePreviewContract());
});

it('exposes only an exact blank input and a historical initial outcome without invented CAS', function (bool $recover) {
    [$input, $proposal, $preview, $result] = mcpCreateContractFixture($recover);
    expect($this->creationValidator->input('forms.create', $input))->toEqual($input)->not->toBe($input)
        ->and(FormCreatePlan::fromProposal($proposal)->recovering())->toBe($recover)
        ->and(array_keys(get_object_vars($proposal->targets[0])))->toBe(['type', 'workspace_id', 'creation_key'])
        ->and($this->creationPreviews->validate('forms.create', 1, $proposal, $preview))->toEqual($preview)->not->toBe($preview)
        ->and((new CreateResult())->validate($result, $proposal))->toEqual($result)->not->toBe($result)
        ->and($this->creationEnvelope->make('forms.create', $recover ? 'unchanged' : 'saved', $result, arguments: $input)->data)
        ->toEqual($result)
        ->and(CreateSchemas::variants())->toBe(['blank']);
})->with([false, true]);

it('rejects structural template publication ownership and synthetic revision inputs', function (Closure $mutate) {
    [$input] = mcpCreateContractFixture();
    $mutate($input);
    expect(fn () => CreateSchemas::validateInput($input))->toThrow(ContractViolation::class)
        ->and(fn () => $this->creationValidator->input('forms.create', $input))->toThrow(ContractViolation::class);
})->with([
    'template' => [fn ($v) => $v->variant = 'template'],
    'structure variant' => [fn ($v) => $v->variant = 'explicit_structure'],
    'structure input' => [fn ($v) => $v->properties = []],
    'template identity' => [fn ($v) => $v->template_id = 1],
    'publication' => [fn ($v) => $v->visibility = 'public'],
    'settings' => [fn ($v) => $v->settings = new stdClass()],
    'creator' => [fn ($v) => $v->creator_id = 1],
    'existing form' => [fn ($v) => $v->form_id = 42],
    'synthetic CAS' => [fn ($v) => $v->expected_revision = 0],
    'approval escape' => [fn ($v) => $v->approved = true],
    'missing key' => [function ($v) {
        unset($v->idempotency_key);
    }],
    'arbitrary key' => [fn ($v) => $v->idempotency_key = 'not-a-uuid'],
    'null variant' => [fn ($v) => $v->variant = null],
    'zero workspace' => [fn ($v) => $v->workspace_id = 0],
    'string workspace' => [fn ($v) => $v->workspace_id = '11'],
    'float workspace' => [fn ($v) => $v->workspace_id = 11.0],
    'empty title' => [fn ($v) => $v->title = ''],
    'too long title' => [fn ($v) => $v->title = str_repeat('a', 256)],
    'numeric title' => [fn ($v) => $v->title = 0],
    'object title' => [fn ($v) => $v->title = new stdClass()],
    'list title' => [fn ($v) => $v->title = []],
]);

it('retains scalar and object distinctions and hashes property-order-equivalent requests equally', function () {
    [$input] = mcpCreateContractFixture();
    $reordered = (object) array_reverse(get_object_vars($input), true);
    $payloads = app(OperationPayloads::class);
    $limit = app(OperationLimits::class)->get('request_bytes');
    expect($payloads->digest($input, $limit))->toBe($payloads->digest($reordered, $limit))
        ->and($payloads->digest((object) ['value' => new stdClass()], $limit))
        ->not->toBe($payloads->digest((object) ['value' => []], $limit))
        ->and($payloads->digest((object) ['value' => 1], $limit))
        ->not->toBe($payloads->digest((object) ['value' => 1.0], $limit));
    foreach (['0', str_repeat("\u{05D0}", 255)] as $title) {
        $input->title = $title;
        expect(CreateSchemas::validateInput($input)->title)->toBe($title);
    }
    foreach ([get_object_vars($input), json_encode($input, JSON_THROW_ON_ERROR), []] as $notObject) {
        expect(fn () => $this->creationValidator->input('forms.create', $notObject))->toThrow(ContractViolation::class);
    }
});

it('keeps initialization out of legacy target formats and refuses synthetic identity or revisions', function (Closure $mutate) {
    [, $proposal] = mcpCreateContractFixture();
    $value = json_decode(JsonValue::canonical($proposal->value()), flags: JSON_THROW_ON_ERROR);
    $mutate($value);
    try {
        $bad = SemanticProposal::fromValue($value);
        FormCreatePlan::fromProposal($bad);
        test()->fail('A substituted creation target was accepted.');
    } catch (OperationException|ContractViolation) {
        expect(true)->toBeTrue();
    }
})->with([
    'legacy version' => [fn ($v) => $v->schema_version = 1],
    'synthetic id' => [fn ($v) => $v->targets[0]->id = 42],
    'synthetic revision' => [fn ($v) => $v->targets[0]->revision = 1],
    'multiple targets' => [fn ($v) => $v->targets[] = clone $v->targets[0]],
    'frozen rows' => [fn ($v) => $v->row_ids = [1]],
    'recipients' => [fn ($v) => $v->recipient_ids = [1]],
    'destination' => [fn ($v) => $v->destination = (object) ['kind' => 'external']],
    'quota' => [fn ($v) => $v->quota = (object) ['forms' => 1]],
    'money' => [fn ($v) => $v->cost = (object) ['amount_minor' => 0, 'currency' => 'USD']],
]);

it('refuses hidden proposal changes rewritten previews and missing native history', function (Closure $mutate) {
    [, $proposal] = mcpCreateContractFixture();
    $value = json_decode(JsonValue::canonical($proposal->value()), flags: JSON_THROW_ON_ERROR);
    $mutate($value);
    expect(fn () => FormCreatePlan::fromProposal(SemanticProposal::fromValue($value)))
        ->toThrow(OperationException::class);
})->with([
    'extra change' => [fn ($v) => $v->changes->publish = true],
    'wrong profile' => [fn ($v) => $v->changes->profile = 'ordinary'],
    'wrong mode' => [fn ($v) => $v->changes->mode = 'retry'],
    'weak grants' => [fn ($v) => $v->changes->required_grants = ['forms.drafts.write']],
    'published definition' => [fn ($v) => $v->changes->definition->visibility = 'public'],
    'nonblank definition' => [fn ($v) => $v->changes->definition->properties = [(object) ['type' => 'text']]],
    'fake source' => [fn ($v) => $v->changes->source_operation_id = F::UUID],
    'recovery without source' => [fn ($v) => $v->changes->mode = 'recover'],
    'changed preview title' => [fn ($v) => $v->changes->preview->title = 'Wrong title'],
    'changed preview workspace' => [fn ($v) => $v->changes->preview->workspace_id = 12],
    'changed preview key' => [fn ($v) => $v->changes->preview->creation_key = F::OTHER_UUID],
    'missing witness' => [function ($v) {
        unset($v->entitlement_witness);
    }],
]);

it('rejects current-state invented identity output extensions and falsely claimed effects', function (Closure $mutate) {
    [$input, $proposal, , $result] = mcpCreateContractFixture();
    $mutate($result);
    expect(fn () => (new CreateResult())->validate($result, $proposal))->toThrow(ContractViolation::class)
        ->and(fn () => $this->creationEnvelope->make('forms.create', 'saved', $result, arguments: $input))
        ->toThrow(ContractViolation::class);
})->with([
    'current observation' => [fn ($v) => $v->observation = 'current'],
    'wrong workspace' => [fn ($v) => $v->workspace_id = 12],
    'foreign ETag' => [fn ($v) => $v->initial_etag = '"form-43-v1"'],
    'later revision' => [fn ($v) => $v->initial_revision = 2],
    'zero identity' => [fn ($v) => $v->form_id = 0],
    'future profile' => [fn ($v) => $v->version = 2],
    'other operation' => [fn ($v) => $v->operation_type = 'forms.restore'],
    'publication' => [fn ($v) => $v->visibility = 'public'],
    'native title' => [fn ($v) => $v->title = 'PRIVATE_CANARY'],
    'definition' => [fn ($v) => $v->properties = []],
    'secrets' => [fn ($v) => $v->token = 'PRIVATE_CANARY'],
    'unperformed effect' => [fn ($v) => $v->effect = 'not_reexecuted'],
    'recovery with write' => [fn ($v) => $v->outcome = 'recovered'],
]);

it('binds saved and unchanged to created and no-write recovery without returning mutable caller objects', function (bool $recover) {
    [$input, , , $result] = mcpCreateContractFixture($recover);
    $valid = $recover ? 'unchanged' : 'saved';
    $copy = $this->creationEnvelope->make('forms.create', $valid, $result, arguments: $input);
    $result->form_id = 99;
    expect($copy->data->form_id)->toBe(42);
    foreach ([$recover ? 'saved' : 'unchanged', 'read', 'awaiting_approval'] as $state) {
        expect(fn () => $this->creationEnvelope->make('forms.create', $state, $copy->data, arguments: $input))
            ->toThrow(ContractViolation::class);
    }
})->with([false, true]);

it('adds an exact retained creation origin without changing the frozen eight-origin fixture or cancellation targets', function (bool $recover) {
    $fixture = R::fixture([...R::ORIGINS, 'forms.create']);
    $record = R::record('forms.create', $recover ? 'unchanged' : 'saved');
    $result = R::contract($fixture, 'operations.result')->make(R::input(), $record);
    $status = R::contract($fixture, 'operations.status')->make(R::input(), $record->receipt);
    expect(R::ORIGINS)->toHaveCount(8)
        ->and($fixture->origins->all())->toHaveCount(9)
        ->and($result->operation)->toBe('forms.create')
        ->and($result->state)->toBe('succeeded')
        ->and($result->data->approval)->toBeNull()
        ->and($result->data->result->outcome)->toBe($recover ? 'recovered' : 'created')
        ->and($status->data->operation_type)->toBe('forms.create')
        ->and(\App\Service\Mcp\Schemas\Cancellation\CancellationSchemas::ORIGINS)->not->toContain('forms.create');
    foreach (['operations.status', 'operations.result'] as $operation) {
        $descriptor = (new \App\Mcp\Tools\OperationRecordTool(
            R::contract($fixture, $operation),
            new \App\Service\Mcp\Runtime\McpRuntimeLimits(),
        ))->toArray();
        expect($descriptor['outputSchema']['oneOf'])->toHaveCount(10)
            ->and(strlen(json_encode($descriptor, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)))->toBeLessThanOrEqual(65536);
    }
})->with([false, true]);
