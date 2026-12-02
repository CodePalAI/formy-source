<?php

use App\Mcp\Tools\OperationRecordTool;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\ProjectedOperationOutcome;
use App\Service\Mcp\Runtime\McpOperationRecordContract;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Runtime\McpToolResponse;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JobState;
use App\Service\Mcp\Schemas\OperationSchema;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\ValueSchema;
use Illuminate\Support\Facades\DB;
use Laravel\Mcp\Transport\JsonRpcRequest;
use Tests\Helpers\McpOperationRecords as R;
use Tests\Helpers\McpSafeFixtures as F;
use Tests\TestCase;

uses(TestCase::class);

beforeEach(function () {
    $this->records = R::fixture();
    $this->statusContract = R::contract($this->records, 'operations.status');
    $this->resultContract = R::contract($this->records, 'operations.result');
});

it('advertises exact canonical SDK names and closed UUID-only inputs without an executor', function (string $id, string $name, string $title) {
    $contract = R::contract($this->records, $id);
    $tool = new OperationRecordTool($contract, new McpRuntimeLimits());
    $descriptor = $tool->toArray();
    expect($descriptor['name'])->toBe($name)
        ->and($descriptor['inputSchema'])->toEqual($this->records->schemas->get($id)->inputJsonSchema())
        ->and($descriptor['inputSchema']['required'])->toBe(['operation_id'])
        ->and($descriptor['inputSchema']['additionalProperties'])->toBeFalse()
        ->and(array_keys(get_object_vars($descriptor['inputSchema']['properties'])))->toBe(['operation_id'])
        ->and($descriptor['title'])->toBe($title)
        ->and($descriptor['annotations'])->toBe([
            'title' => $title, 'readOnlyHint' => true, 'destructiveHint' => false, 'idempotentHint' => true, 'openWorldHint' => false,
        ])
        ->and((new ReflectionClass($tool))->hasMethod('handle'))->toBeFalse();
})->with([
    ['operations.status', 'formy_get_operation', 'Get request status'],
    ['operations.result', 'formy_get_operation_result', 'Get request result'],
]);

it('publishes every registered original result format with exact origin and receipt versions', function () {
    $descriptor = (new OperationRecordTool($this->resultContract, new McpRuntimeLimits()))->toArray();
    $output = $descriptor['outputSchema'];
    expect(R::ORIGINS)->toHaveCount(8)
        ->and($this->records->states[CancellationSchemas::OPERATION]->schema->jsonSchema())->toEqual(CancellationSchemas::result()->jsonSchema());
    expect($output['$schema'])->toBe('https://json-schema.org/draft/2020-12/schema')
        ->and($output['type'])->toBe('object')
        ->and($output['oneOf'])->toHaveCount(count(R::ORIGINS) + 1);
    foreach (R::ORIGINS as $index => $id) {
        $case = $output['oneOf'][$index];
        $data = $case['properties']->data;
        expect($case['additionalProperties'])->toBeFalse()
            ->and($case['required'])->toBe(['kind', 'operation', 'version', 'state', 'data'])
            ->and($case['properties']->operation['enum'])->toBe([$id])
            ->and($case['properties']->state['enum'])->toBe(array_column(JobState::cases(), 'value'))
            ->and($case['properties']->version)->toBe(ValueSchema::integer(1, 1)->jsonSchema())
            ->and($data['additionalProperties'])->toBeFalse()
            ->and($data['required'])->toBe(['receipt', 'approval', 'result'])
            ->and($data['properties']->approval)->toBe(['type' => 'null'])
            ->and($data['properties']->result)->toEqual(['type' => 'object'] + $this->records->states[$id]->schema->jsonSchema())
            ->and($data['properties']->receipt['properties']->operation_type['enum'])->toBe([$id])
            ->and($data['properties']->receipt['properties']->operation_version)->toBe(ValueSchema::integer(1, 1)->jsonSchema());
    }
    expect($output['oneOf'][count(R::ORIGINS)]['properties']->kind['enum'])->toBe(['error']);
});

it('narrows status origins and versions without replacing the real receipt state with read', function () {
    $cases = $this->statusContract->outputJsonSchema()['oneOf'];
    foreach (R::ORIGINS as $index => $id) {
        $case = $cases[$index];
        expect($case['properties']->operation['enum'])->toBe(['operations.status'])
            ->and($case['properties']->state['enum'])->toBe(['read'])
            ->and($case['properties']->data['properties']->state['enum'])->toBe(array_column(JobState::cases(), 'value'))
            ->and($case['properties']->data['properties']->operation_type['enum'])->toBe([$id])
            ->and($case['properties']->data['properties']->operation_version)->toBe(ValueSchema::integer(1, 1)->jsonSchema());
    }
});

it('returns independent deterministic descriptors rather than a mutable schema cache', function () {
    $expected = (new OperationRecordTool($this->resultContract, new McpRuntimeLimits()))->toArray();
    $reversed = R::fixture(array_reverse(R::ORIGINS));
    expect((new OperationRecordTool(R::contract($reversed, 'operations.result'), new McpRuntimeLimits()))->toArray())->toEqual($expected);
    $changed = (new OperationRecordTool($this->resultContract, new McpRuntimeLimits()))->toArray();
    $changed['outputSchema']['oneOf'][0]['properties']->data['properties']->result = [];
    $changed['inputSchema']['properties']->operation_id = ['type' => 'number'];
    expect((new OperationRecordTool($this->resultContract, new McpRuntimeLimits()))->toArray())->toEqual($expected);
});

it('retains historical formats across new-effect outages without calling readiness or granting authority', function () {
    $descriptor = (new OperationRecordTool($this->resultContract, new McpRuntimeLimits()))->toArray();
    foreach ($this->records->states as $state) {
        $state->ready = true;
    }
    expect((new OperationRecordTool($this->resultContract, new McpRuntimeLimits()))->toArray())->toEqual($descriptor);
    foreach ($this->records->states as $id => $state) {
        $state->ready = false;
        expect($this->resultContract->make(R::input(), R::record($id))->operation)->toBe($id)
            ->and($state->ready_calls)->toBe(0);
    }
    expect((new OperationRecordTool($this->resultContract, new McpRuntimeLimits()))->toArray())->toEqual($descriptor);
});

it('does not promote unregistered metadata and refuses an empty registered record set', function () {
    $fixture = R::fixture(registered: ['forms.visibility']);
    $contract = R::contract($fixture, 'operations.result');
    expect($contract->outputJsonSchema()['oneOf'])->toHaveCount(2)
        ->and($fixture->origins->registered('forms.trash', 1))->toBeNull()
        ->and(fn () => $contract->make(R::input(), R::record('forms.trash')))->toThrow(ContractViolation::class)
        ->and(fn () => R::contract(R::fixture(registered: []), 'operations.status'))->toThrow(McpRuntimeFailure::class);
    foreach ($fixture->states as $state) {
        expect($state->ready_calls)->toBe(0);
    }
});

it('constructs and projects records without ledger database or domain authorization calls', function () {
    $connection = DB::connection();
    $connection->flushQueryLog();
    $connection->enableQueryLog();
    try {
        $fixture = R::fixture();
        foreach (['operations.status', 'operations.result'] as $reader) {
            $contract = R::contract($fixture, $reader);
            (new OperationRecordTool($contract, new McpRuntimeLimits()))->toArray();
            foreach (R::ORIGINS as $origin) {
                $contract->make(
                    R::input(),
                    $reader === 'operations.status' ? R::receipt($origin) : R::record($origin),
                );
                expect($fixture->states[$origin]->ready_calls)->toBe(0);
            }
        }
        expect($connection->getQueryLog())->toBe([]);
    } finally {
        $connection->disableQueryLog();
        $connection->flushQueryLog();
    }
});

it('fails closed if registered adapter policy identity schema version or description drifts', function (string $defect) {
    $state = $this->records->states['forms.visibility'];
    match ($defect) {
        'adapter' => $state->adapter = Mockery::mock(DurableOperationAdapter::class),
        'policy' => $state->policy = Mockery::mock(McpExecutionPolicy::class),
        'schema' => $state->schema = ValueSchema::object(['unreviewed' => ValueSchema::boolean()]),
        'version' => $state->version = 2,
        'id' => $state->id = 'forms.trash',
        'description' => $state->description = 'Different descriptor.',
    };
    expect(fn () => $this->resultContract->make(R::input(), R::record('forms.visibility')))->toThrow(McpRuntimeFailure::class)
        ->and(fn () => $this->statusContract->make(R::input(), R::receipt('forms.visibility')))->toThrow(McpRuntimeFailure::class)
        ->and(fn () => (new OperationRecordTool($this->resultContract, new McpRuntimeLimits()))->toArray())->toThrow(McpRuntimeFailure::class);
})->with(['adapter', 'policy', 'schema', 'version', 'id', 'description']);

it('reports unavailable registration through the parent error layer without an error-only descriptor', function () {
    $this->records->states['forms.visibility']->description = 'Changed registered descriptor.';
    $response = McpToolResponse::run(
        new JsonRpcRequest('unavailable-record', 'tools/call', []),
        fn () => $this->resultContract->make(R::input(), R::record('forms.visibility')),
    )->toArray()['result'];
    expect($response['isError'])->toBeTrue()
        ->and($response['structuredContent']->code)->toBe('operation_unavailable')
        ->and(fn () => $this->resultContract->outputJsonSchema())->toThrow(McpRuntimeFailure::class);
});

it('enforces the actual configured whole-descriptor byte limit without truncating the native union', function (string $reader) {
    $contract = R::contract($this->records, $reader);
    $descriptor = (new OperationRecordTool($contract, new McpRuntimeLimits()))->toArray();
    $bytes = strlen(json_encode($descriptor, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
    expect($bytes)->toBeGreaterThan(1024)
        ->and((new OperationRecordTool($contract, new McpRuntimeLimits(maxResponseBytes: $bytes)))->toArray())->toEqual($descriptor)
        ->and(fn () => (new OperationRecordTool($contract, new McpRuntimeLimits(maxResponseBytes: $bytes - 1)))->toArray())
        ->toThrow(LogicException::class)
        ->and($descriptor['outputSchema']['oneOf'])->toHaveCount(count(R::ORIGINS) + 1);
})->with(['operations.status', 'operations.result']);

it('rejects unsupported reader identities or reader input and version drift at construction', function (string $defect) {
    $metadata = $this->records->metadata->get('operations.status');
    $schema = $this->records->schemas->get('operations.status');
    if ($defect === 'reader') {
        $metadata = $this->records->metadata->get('forms.read');
    } else {
        $schema = new OperationSchema(
            $defect === 'identity' ? 'operations.result' : 'operations.status',
            $defect === 'version' ? 2 : 1,
            match ($defect) {
                'extra-input' => ValueSchema::object(['operation_id' => Scalars::uuid(), 'approved' => ValueSchema::boolean()]),
                'optional-id' => ValueSchema::object(['operation_id' => Scalars::uuid()], []),
                'nullable-id' => ValueSchema::object(['operation_id' => Scalars::uuid()->nullable()]),
                'wrong-id-type' => ValueSchema::object(['operation_id' => Scalars::id()]),
                default => $schema->input,
            },
            ['read' => ValueSchema::object([])],
            $schema->variants,
            $defect === 'fields',
        );
    }
    expect(fn () => new McpOperationRecordContract($metadata, $schema, $this->records->origins))
        ->toThrow(LogicException::class);
})->with(['reader', 'identity', 'version', 'extra-input', 'optional-id', 'nullable-id', 'wrong-id-type', 'fields']);

it('validates and detaches only an exact operation UUID argument', function () {
    $input = R::input();
    $validated = $this->statusContract->input($input);
    expect($validated)->toEqual($input)->not->toBe($input);
    $input->operation_id = F::OTHER_UUID;
    expect($validated->operation_id)->toBe(F::UUID);
    $validated->approved = true;
    expect(fn () => $this->statusContract->make($validated, R::receipt('forms.visibility')))->toThrow(ContractViolation::class);
});

it('rejects arbitrary typed IDs selectors credentials and extra input fields', function (mixed $arguments) {
    foreach ([$this->statusContract, $this->resultContract] as $contract) {
        try {
            $contract->input($arguments);
            $this->fail('Invalid record arguments were accepted.');
        } catch (ContractViolation $error) {
            expect($error->errorCode)->toBe(ErrorCode::InvalidInput)
                ->and($error->getMessage())->not->toContain('PRIVATE_CANARY');
        }
    }
})->with([
    'null' => [null],
    'list' => [[]],
    'map' => [['operation_id' => F::UUID]],
    'missing' => [new stdClass()],
    'null UUID' => [(object) ['operation_id' => null]],
    'numeric ID' => [(object) ['operation_id' => 42]],
    'float ID' => [(object) ['operation_id' => 42.0]],
    'non UUID' => [(object) ['operation_id' => 'PRIVATE_CANARY']],
    'trailing newline' => [(object) ['operation_id' => F::UUID."\n"]],
    'UUID array' => [(object) ['operation_id' => [F::UUID]]],
    'selector' => [(object) ['operation_id' => F::UUID, 'operation' => 'forms.trash']],
    'approval flag' => [(object) ['operation_id' => F::UUID, 'approved' => true]],
    'credential' => [(object) ['operation_id' => F::UUID, 'token' => 'PRIVATE_CANARY']],
]);

it('preserves every actual job state and detached counters in a canonical status read', function (JobState $state) {
    $receipt = R::receipt('submissions.export', $state->value);
    $result = $this->statusContract->make(R::input(), $receipt);
    expect($result->kind)->toBe('result')
        ->and($result->operation)->toBe('operations.status')
        ->and($result->version)->toBe(1)
        ->and($result->state)->toBe('read')
        ->and($result->data)->toEqual($receipt)->not->toBe($receipt)
        ->and($result->data->state)->toBe($state->value);
    $receipt->state = 'PRIVATE_CANARY';
    expect($result->data->state)->toBe($state->value);
    if ($receipt->outcomes !== []) {
        $receipt->outcomes[0]->item_id = 99;
        expect($result->data->outcomes[0]->item_id)->toBe(1);
    }
})->with(JobState::cases());

it('preserves the original common result envelope and exact changed or unchanged native projection', function (string $origin, string $nativeState) {
    $record = R::record($origin, $nativeState);
    $original = $this->records->origins->registered($origin, 1)->output->make($record->receipt, null, $record->result);
    $result = $this->resultContract->make(R::input(), $record);
    expect($result)->toEqual($original)->not->toBe($original)
        ->and($result->operation)->toBe($origin)
        ->and($result->state)->toBe('succeeded')
        ->and($result->data->approval)->toBeNull()
        ->and($result->data->receipt)->toEqual($record->receipt)->not->toBe($record->receipt)
        ->and($result->data->result)->toEqual($record->result)->not->toBe($record->result);
    $record->receipt->state = 'PRIVATE_CANARY';
    $record->result->kind = 'PRIVATE_CANARY';
    expect(json_encode($result, JSON_THROW_ON_ERROR))->not->toContain('PRIVATE_CANARY');
})->with(array_merge(
    array_merge(...array_map(fn (string $id) => [[$id, 'saved'], [$id, 'unchanged']], R::formOrigins())),
    [['submissions.export', 'available'], ['submissions.export', 'pending'], ['submissions.export', 'unavailable']],
    array_map(fn (string $state) => [CancellationSchemas::OPERATION, $state], [
        'saved', 'already_requested', 'no_unstarted_work', 'pending_approval_cancelled', 'running', 'accepted', 'uncertain',
    ]),
));

it('keeps the zero-effect cancellation command independent from its detached target snapshot', function (string $state) {
    $record = R::record(CancellationSchemas::OPERATION, $state);
    $result = $this->resultContract->make(R::input(), $record);
    $own = $result->data->receipt;
    $native = $result->data->result;
    $target = $native->target_receipt_at_commit;
    expect($result->operation)->toBe(CancellationSchemas::OPERATION)
        ->and($result->state)->toBe('succeeded')
        ->and($own->operation_id)->toBe(R::input()->operation_id)->not->toBe($native->target_operation_id)
        ->and($own->operation_type)->toBe(CancellationSchemas::OPERATION)
        ->and($target->operation_id)->toBe($native->target_operation_id)
        ->and($target->operation_type)->toBeIn(CancellationSchemas::ORIGINS)
        ->and($target->operation_version)->toBe(1)
        ->and($target)->toEqual($record->result->target_receipt_at_commit)->not->toBe($record->result->target_receipt_at_commit)
        ->and($native->rollback)->toBe('not_performed')
        ->and($own->cancel_requested)->toBeFalse()
        ->and($own->artifact_ids)->toBe([])
        ->and($own->outcomes)->toBe([])
        ->and($own->outcomes_truncated)->toBeFalse();
    foreach (['total', 'completed', 'failed', 'accepted', 'uncertain'] as $counter) {
        expect($own->{$counter})->toBe(0);
    }
    $record->result->target_receipt_at_commit->state = 'PRIVATE_CANARY';
    if ($record->result->target_receipt_at_commit->outcomes !== []) {
        $record->result->target_receipt_at_commit->outcomes[0]->item_id = 99;
        expect($target->outcomes[0]->item_id)->toBe(1);
    }
    expect(json_encode($result, JSON_THROW_ON_ERROR))->not->toContain('PRIVATE_CANARY')
        ->and($this->records->states[CancellationSchemas::OPERATION]->ready_calls)->toBe(0);
})->with(['saved', 'already_requested', 'no_unstarted_work', 'pending_approval_cancelled', 'running', 'accepted', 'uncertain']);

it('rejects malformed or recursive cancellation targets and rollback or current-state claims', function (Closure $mutate) {
    $record = R::record(CancellationSchemas::OPERATION);
    $mutate($record->result);
    expect(fn () => $this->resultContract->make(R::input(), $record))->toThrow(ContractViolation::class);
})->with(array_map(fn (Closure $mutate) => [$mutate], R::cancellationShapeDefects()));

it('requires all six native cancellation and thirteen recorded target fields', function (string $target) {
    $record = R::record(CancellationSchemas::OPERATION);
    $object = $target === 'native' ? $record->result : $record->result->target_receipt_at_commit;
    expect(get_object_vars($object))->toHaveCount($target === 'native' ? 6 : 13);
    foreach (array_keys(get_object_vars($object)) as $key) {
        $value = $object->{$key};
        unset($object->{$key});
        expect(fn () => $this->resultContract->make(R::input(), $record))->toThrow(ContractViolation::class);
        $object->{$key} = $value;
    }
})->with(['native', 'target-receipt']);

it('does not treat a shape-valid cancellation record as source or preview binding proof', function (Closure $mutate) {
    $record = R::record(CancellationSchemas::OPERATION);
    $mutate($record->result);
    $result = $this->resultContract->make(R::input(), $record);
    expect($result->data->result)->toEqual($record->result)
        ->and($result->data->approval)->toBeNull()
        ->and($this->records->states[CancellationSchemas::OPERATION]->ready_calls)->toBe(0);
})->with(array_map(fn (Closure $mutate) => [$mutate], R::cancellationBindingCounterexamples()));

it('binds cancellation reads to the command UUID version and own receipt consistency', function (Closure $mutate) {
    $record = R::record(CancellationSchemas::OPERATION);
    $mutate($record->receipt, $record->result);
    expect(fn () => $this->statusContract->make(R::input(), $record->receipt))->toThrow(ContractViolation::class)
        ->and(fn () => $this->resultContract->make(R::input(), $record))->toThrow(ContractViolation::class);
})->with([
    'target UUID is not requested command' => [fn ($receipt, $result) => $receipt->operation_id = $result->target_operation_id],
    'command version' => [fn ($receipt) => $receipt->operation_version = 2],
    'nonzero completed count' => [fn ($receipt) => $receipt->completed = 1],
    'target outcome is not a command effect' => [fn ($receipt, $result) => $receipt->outcomes = $result->target_receipt_at_commit->outcomes],
]);

it('rejects a foreign native result or origin under the cancellation command', function (string $defect) {
    $record = R::record(CancellationSchemas::OPERATION);
    if ($defect === 'origin') {
        $record->receipt->operation_type = 'submissions.export';
    } else {
        $record->result = R::nativeResult('submissions.export');
    }
    expect(fn () => $this->resultContract->make(R::input(), $record))->toThrow(ContractViolation::class);
})->with(['origin', 'native-result']);

it('does not relabel committed nonterminal uncertain or stopped job outcomes as succeeded', function (JobState $state) {
    $record = R::record('submissions.export', 'pending', $state->value);
    $result = $this->resultContract->make(R::input(), $record);
    expect($result->state)->toBe($state->value)
        ->and($result->data->receipt->state)->toBe($state->value)
        ->and($result->data->result)->toEqual($record->result);
})->with(array_values(array_filter(JobState::cases(), fn (JobState $state) =>
    ! in_array($state, [JobState::AwaitingApproval, JobState::Denied, JobState::Stale], true))));

it('keeps export domain metadata independent from empty generic artifact IDs and row counts', function () {
    $record = R::record('submissions.export');
    $result = $this->resultContract->make(R::input(), $record);
    expect($result->data->receipt->artifact_ids)->toBe([])
        ->and($result->data->receipt->total)->toBe(1)
        ->and($result->data->receipt->completed)->toBe(1)
        ->and($result->data->result->row_count)->toBe(0)
        ->and($result->data->result->artifact->artifact_id)->toBe(F::OTHER_UUID)
        ->and($result->data->result->artifact->expires_at)->toBe('2026-04-02T13:00:00Z');
    $record->result->artifact->bytes = 999;
    $record->result->field_ids[] = 'other';
    expect($result->data->result->artifact->bytes)->toBe(123)
        ->and($result->data->result->field_ids)->toBe(['name', 'lines::old']);
});

it('preserves synchronous zero-effect receipts and recorded-not-current lifecycle outcomes', function () {
    $record = R::record('forms.visibility');
    $record->result->items[] = clone $record->result->items[0];
    $record->result->items[1]->form_id = 43;
    $record->result->items[1]->etag = '"form-43-v8"';
    $record->result->counts->targets = $record->result->counts->changes = 2;
    $result = $this->resultContract->make(R::input(), $record);
    expect($result->data->receipt->total)->toBe(0)
        ->and($result->data->receipt->completed)->toBe(0)
        ->and($result->data->result->counts->changes)->toBe(2)
        ->and($result->data->result->observation)->toBe('recorded')
        ->and(property_exists($result->data->result->items[0], 'visibility'))->toBeFalse();
    $record->result->items[0]->revision = 999;
    expect($result->data->result->items[0]->revision)->toBe(8);
});

it('requires a non-null native result rather than reconstructing one from status or a pending receipt', function (JobState $state, string $defect) {
    $record = R::record('forms.visibility', jobState: $state->value);
    if ($defect === 'missing') {
        unset($record->result);
    } else {
        $record->result = null;
    }
    expect(fn () => $this->resultContract->make(R::input(), $record))->toThrow(ContractViolation::class);
})->with(JobState::cases())->with(['missing', 'null']);

it('never treats an uncommitted approval receipt as a native result even if a caller adds one', function () {
    $record = R::record('forms.visibility', jobState: 'awaiting_approval');
    expect(fn () => $this->resultContract->make(R::input(), $record))->toThrow(ContractViolation::class);
});

it('rejects wrong requested UUIDs for both reads even when the origin and native shape are valid', function () {
    $input = (object) ['operation_id' => F::OTHER_UUID];
    expect(fn () => $this->statusContract->make($input, R::receipt('forms.visibility')))->toThrow(ContractViolation::class)
        ->and(fn () => $this->resultContract->make($input, R::record('forms.visibility')))->toThrow(ContractViolation::class);
});

it('rejects inconsistent receipt identity version state and bounded item counters on both read paths', function (Closure $mutate) {
    $record = R::record('submissions.export');
    $mutate($record->receipt);
    foreach ([
        [$this->statusContract, $record->receipt],
        [$this->resultContract, $record],
    ] as [$contract, $value]) {
        try {
            $contract->make(R::input(), $value);
            $this->fail('An invalid ledger DTO was accepted.');
        } catch (ContractViolation $error) {
            expect($error->errorCode)->toBe(ErrorCode::InvalidOutput)
                ->and($error->getMessage())->not->toContain('PRIVATE_CANARY');
        }
    }
})->with([
    'unregistered origin' => [fn ($receipt) => $receipt->operation_type = 'forms.restore'],
    'reader origin' => [fn ($receipt) => $receipt->operation_type = 'operations.status'],
    'unknown origin' => [fn ($receipt) => $receipt->operation_type = 'PRIVATE_CANARY'],
    'wrong version' => [fn ($receipt) => $receipt->operation_version = 2],
    'float version' => [fn ($receipt) => $receipt->operation_version = 1.0],
    'missing origin' => [function ($receipt) {
        unset($receipt->operation_type);
    }],
    'unknown state' => [fn ($receipt) => $receipt->state = 'saved'],
    'bad UUID' => [fn ($receipt) => $receipt->operation_id = 'PRIVATE_CANARY'],
    'counter overflow' => [fn ($receipt) => $receipt->failed = 1],
    'failed success' => [fn ($receipt) => $receipt->completed = 0],
    'duplicate outcome' => [fn ($receipt) => $receipt->outcomes[] = clone $receipt->outcomes[0]],
    'too many outcomes' => [fn ($receipt) => $receipt->outcomes = array_fill(0, 101, $receipt->outcomes[0])],
    'bad outcome index' => [fn ($receipt) => $receipt->outcomes[0]->item_id = 2],
    'success failure code' => [fn ($receipt) => $receipt->outcomes[0]->code = 'provider_failure'],
    'unknown receipt field' => [fn ($receipt) => $receipt->ciphertext = 'PRIVATE_CANARY'],
    'unknown outcome field' => [fn ($receipt) => $receipt->outcomes[0]->payload = 'PRIVATE_CANARY'],
]);

it('rejects foreign native identities future versions private extensions and current-state inventions', function (Closure $mutate) {
    $record = R::record('forms.visibility');
    $mutate($record);
    expect(fn () => $this->resultContract->make(R::input(), $record))->toThrow(ContractViolation::class);
})->with([
    'foreign origin' => [fn ($record) => $record->receipt->operation_type = 'forms.trash'],
    'foreign native operation' => [fn ($record) => $record->result->operation_type = 'forms.trash'],
    'future native version' => [fn ($record) => $record->result->version = 2],
    'future operation version' => [fn ($record) => $record->result->operation_version = 2],
    'wrong lifecycle variant' => [fn ($record) => $record->result->variant = 'public'],
    'current observation' => [fn ($record) => $record->result->observation = 'current'],
    'current visibility' => [fn ($record) => $record->result->items[0]->visibility = 'draft'],
    'ciphertext' => [fn ($record) => $record->result_ciphertext = 'PRIVATE_CANARY'],
    'approval continuation' => [fn ($record) => $record->approval = (object) ['url' => 'PRIVATE_CANARY']],
    'extra null approval' => [fn ($record) => $record->approval = null],
    'raw definition' => [fn ($record) => $record->result->items[0]->properties = []],
    'preview result' => [fn ($record) => $record->result->effect = 'not_executed'],
    'unknown result field' => [fn ($record) => $record->result->token = 'PRIVATE_CANARY'],
    'list result' => [fn ($record) => $record->result = []],
    'serialized result' => [fn ($record) => $record->result = json_encode($record->result, JSON_THROW_ON_ERROR)],
]);

it('does not accept models ciphertext arbitrary schemas or detached outcome DTOs as authorized records', function () {
    $record = R::record('forms.visibility');
    foreach ([
        null, [], 'PRIVATE_CANARY',
        new McpOperation(),
        new ProjectedOperationOutcome($record->receipt, null, $record->result),
        $this->resultContract->make(R::input(), $record),
        (object) ['type' => 'object', 'properties' => new stdClass()],
    ] as $value) {
        expect(fn () => $this->resultContract->make(R::input(), $value))->toThrow(ContractViolation::class);
    }
});

it('preserves exact structured and text parity through the parent response layer', function (string $reader, string $origin) {
    $contract = R::contract($this->records, $reader);
    $record = $reader === 'operations.status' ? R::receipt($origin) : R::record($origin);
    $response = McpToolResponse::run(
        new JsonRpcRequest('record-1', 'tools/call', []),
        fn () => $contract->make(R::input(), $record),
    )->toArray()['result'];
    expect($response['isError'])->toBeFalse()
        ->and(json_decode($response['content'][0]['text'], false, 32, JSON_THROW_ON_ERROR))
        ->toEqual($response['structuredContent']);
})->with(['operations.status', 'operations.result'])->with(['forms.visibility', CancellationSchemas::OPERATION]);

it('leaves a genuine ledger InvalidState on the existing error path rather than manufacturing a pending result', function () {
    $called = false;
    $ledgerResult = static fn () => throw new OperationException(OperationFailure::InvalidState);
    $response = McpToolResponse::run(new JsonRpcRequest('pending-record', 'tools/call', []), function () use ($ledgerResult, &$called) {
        $authorized = $ledgerResult();
        $called = true;

        return $this->resultContract->make(R::input(), $authorized);
    })->toArray()['result'];
    expect($called)->toBeFalse()
        ->and($response['isError'])->toBeTrue()
        ->and($response['structuredContent']->kind)->toBe('error')
        ->and($response['structuredContent']->code)->toBe('invalid_state')
        ->and(json_decode($response['content'][0]['text'], false, 32, JSON_THROW_ON_ERROR))->toEqual($response['structuredContent']);
});
