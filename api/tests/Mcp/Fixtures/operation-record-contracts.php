<?php

use App\Mcp\Tools\OperationRecordTool;
use App\Service\Mcp\Runtime\McpOperationRecordContract;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\ErrorEnvelope;
use App\Service\Mcp\Schemas\JobState;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\SchemaValidator;
use Illuminate\Foundation\Application;
use Tests\Helpers\McpOperationRecords as R;
use Tests\Helpers\McpSafeFixtures as F;

require __DIR__.'/../../../vendor/autoload.php';

// Only application paths are needed by the source registries; no kernel or database is booted.
new Application(dirname(__DIR__, 3));
$fixture = R::fixture();
$contracts = [
    'operations.status' => R::contract($fixture, 'operations.status'),
    'operations.result' => R::contract($fixture, 'operations.result'),
];
$descriptors = array_map(
    fn (McpOperationRecordContract $contract) => (new OperationRecordTool($contract, new McpRuntimeLimits()))->toArray(),
    $contracts,
);
$copy = static fn (mixed $value): mixed => json_decode(json_encode($value, JSON_THROW_ON_ERROR), false, 64, JSON_THROW_ON_ERROR);
$accepts = static function (string $reader, string $scope, mixed $value) use ($contracts): bool {
    $contract = $contracts[$reader];
    try {
        if ($scope === 'input') {
            $contract->input($value);

            return true;
        }
        if (! $value instanceof stdClass) {
            return false;
        }
        if (($value->kind ?? null) === 'error') {
            (new SchemaValidator())->validate(ErrorEnvelope::schema(), $value, ErrorCode::InvalidOutput);

            return true;
        }
        if (! isset($value->data) || ! $value->data instanceof stdClass) {
            return false;
        }
        $dto = clone $value->data;
        if ($reader === 'operations.result') {
            if (! property_exists($dto, 'approval') || $dto->approval !== null) {
                return false;
            }
            unset($dto->approval);
        }
        $projected = $contract->make(R::input(), $dto);

        return JsonValue::canonical($projected, ContractLimits::output()) === JsonValue::canonical($value, ContractLimits::output());
    } catch (ContractViolation) {
        return false;
    }
};
$cases = [];
$add = static function (
    string $label,
    string $reader,
    string $scope,
    mixed $value,
    bool $schemaAccepts,
    ?bool $phpAccepts = null,
    ?string $outsidePureContract = null,
) use (&$cases, $accepts, $copy): void {
    $expected = $phpAccepts ?? $schemaAccepts;
    if ($accepts($reader, $scope, $value) !== $expected) {
        throw new RuntimeException('The synthetic PHP record parity case failed: '.$label);
    }
    $cases[] = [
        'label' => $label, 'reader' => $reader, 'scope' => $scope,
        'schema_accepts' => $schemaAccepts, 'php_accepts' => $expected, 'value' => $copy($value),
        ...($outsidePureContract === null ? [] : ['outside_pure_contract' => $outsidePureContract]),
    ];
};

foreach ($contracts as $reader => $contract) {
    $add('exact-input', $reader, 'input', R::input(), true);
    foreach ([
        'empty' => new stdClass(),
        'list' => [],
        'null' => null,
        'number' => (object) ['operation_id' => 42],
        'malformed' => (object) ['operation_id' => 'fixture-not-a-uuid'],
        'newline' => (object) ['operation_id' => F::UUID."\n"],
        'selector' => (object) ['operation_id' => F::UUID, 'operation' => 'forms.visibility'],
        'approval-flag' => (object) ['operation_id' => F::UUID, 'approved' => true],
    ] as $name => $input) {
        $add($name, $reader, 'input', $input, false);
    }
    $error = ErrorEnvelope::fromViolation(new ContractViolation(ErrorCode::InvalidState));
    $add('invalid-state-error', $reader, 'output', $error, true);
    $error->private = 'synthetic-private-canary';
    $add('unknown-error-field', $reader, 'output', $error, false);
    foreach (R::ORIGINS as $origin) {
        $dto = $reader === 'operations.status' ? R::receipt($origin) : R::record($origin);
        $value = $contract->make(R::input(), $dto);
        $add($origin, $reader, 'output', $value, true);
        foreach (array_keys(get_object_vars($value)) as $key) {
            $invalid = $copy($value);
            unset($invalid->{$key});
            $add($origin.'-missing-'.$key, $reader, 'output', $invalid, false);
        }
        foreach (['root', 'data', 'receipt', 'native'] as $target) {
            if ($reader === 'operations.status' && in_array($target, ['receipt', 'native'], true)) {
                continue;
            }
            $invalid = $copy($value);
            $object = match ($target) {
                'root' => $invalid,
                'data' => $invalid->data,
                'receipt' => $invalid->data->receipt,
                'native' => $invalid->data->result,
            };
            $object->private = 'synthetic-private-canary';
            $add($origin.'-unknown-'.$target, $reader, 'output', $invalid, false);
        }
        $invalid = $copy($value);
        $receipt = $reader === 'operations.status' ? $invalid->data : $invalid->data->receipt;
        $receipt->operation_version = 2;
        $add($origin.'-wrong-origin-version', $reader, 'output', $invalid, false);
        $receipt->operation_version = 1;
        $receipt->operation_id = F::OTHER_UUID;
        $add($origin.'-wrong-requested-uuid', $reader, 'output', $invalid, true, false);
    }
}

foreach (JobState::cases() as $state) {
    $receipt = R::receipt('submissions.export', $state->value);
    $add('job-'.$state->value, 'operations.status', 'output', $contracts['operations.status']->make(R::input(), $receipt), true);
}

foreach (R::formOrigins() as $origin) {
    $value = $contracts['operations.result']->make(R::input(), R::record($origin, 'unchanged'));
    $add($origin.'-unchanged', 'operations.result', 'output', $value, true);
}
foreach (['pending', 'unavailable'] as $state) {
    $value = $contracts['operations.result']->make(R::input(), R::record('submissions.export', $state));
    $add('export-'.$state, 'operations.result', 'output', $value, true);
}

$baseline = $contracts['operations.result']->make(R::input(), R::record('forms.visibility'));
foreach (['receipt', 'approval', 'result'] as $key) {
    $invalid = $copy($baseline);
    unset($invalid->data->{$key});
    $add('missing-data-'.$key, 'operations.result', 'output', $invalid, false);
}
foreach ([
    'null-result' => static fn ($value) => $value->data->result = null,
    'approval-continuation' => static fn ($value) => $value->data->approval = (object) ['url' => 'synthetic-private-canary'],
    'reader-wrapper' => static fn ($value) => $value->operation = 'operations.result',
    'foreign-origin' => static fn ($value) => $value->data->receipt->operation_type = 'forms.trash',
    'future-native-version' => static fn ($value) => $value->data->result->version = 2,
    'current-observation' => static fn ($value) => $value->data->result->observation = 'current',
    'current-visibility' => static fn ($value) => $value->data->result->items[0]->visibility = 'draft',
] as $label => $mutate) {
    $invalid = $copy($baseline);
    $mutate($invalid);
    $add($label, 'operations.result', 'output', $invalid, false);
}
foreach ([
    'state-mismatch' => static fn ($value) => $value->state = 'failed',
    'counter-mismatch' => static fn ($value) => $value->data->receipt->completed = 1,
] as $label => $mutate) {
    $invalid = $copy($baseline);
    $mutate($invalid);
    $add($label, 'operations.result', 'output', $invalid, true, false);
}

foreach (['already_requested', 'no_unstarted_work', 'pending_approval_cancelled', 'running', 'accepted', 'uncertain'] as $state) {
    $value = $contracts['operations.result']->make(R::input(), R::record(CancellationSchemas::OPERATION, $state));
    $add('cancellation-'.$state, 'operations.result', 'output', $value, true);
}
$cancellation = $contracts['operations.result']->make(R::input(), R::record(CancellationSchemas::OPERATION));
foreach (R::cancellationShapeDefects() as $label => $mutate) {
    $invalid = $copy($cancellation);
    $mutate($invalid->data->result);
    $add('cancellation-'.$label, 'operations.result', 'output', $invalid, false);
}
foreach (['native', 'target-receipt'] as $target) {
    $object = $target === 'native' ? $cancellation->data->result : $cancellation->data->result->target_receipt_at_commit;
    foreach (array_keys(get_object_vars($object)) as $key) {
        $invalid = $copy($cancellation);
        $object = $target === 'native' ? $invalid->data->result : $invalid->data->result->target_receipt_at_commit;
        unset($object->{$key});
        $add('cancellation-missing-'.$target.'-'.$key, 'operations.result', 'output', $invalid, false);
    }
}
foreach ([
    'foreign outer operation' => static fn ($value) => $value->operation = 'submissions.export',
    'foreign own receipt origin' => static fn ($value) => $value->data->receipt->operation_type = 'submissions.export',
    'future envelope version' => static fn ($value) => $value->version = 2,
    'foreign native result' => static fn ($value) => $value->data->result = R::nativeResult('submissions.export'),
] as $label => $mutate) {
    $invalid = $copy($cancellation);
    $mutate($invalid);
    $add('cancellation-'.$label, 'operations.result', 'output', $invalid, false);
}
foreach ([
    'outer state mismatch' => static fn ($value) => $value->state = 'failed',
    'uncommitted own receipt with result' => static function ($value): void {
        $value->state = $value->data->receipt->state = 'awaiting_approval';
    },
] as $label => $mutate) {
    $invalid = $copy($cancellation);
    $mutate($invalid);
    $add('cancellation-'.$label, 'operations.result', 'output', $invalid, true, false);
}
foreach ($contracts as $reader => $contract) {
    $value = $reader === 'operations.status'
        ? $contract->make(R::input(), R::receipt(CancellationSchemas::OPERATION))
        : $cancellation;
    foreach ([
        'target UUID substituted for requested command' => static fn ($receipt) => $receipt->operation_id = $cancellation->data->result->target_operation_id,
        'own counter exceeds zero effects' => static fn ($receipt) => $receipt->completed = 1,
        'own outcome without persisted effect' => static fn ($receipt) => $receipt->outcomes = $copy($cancellation->data->result->target_receipt_at_commit->outcomes),
    ] as $label => $mutate) {
        $invalid = $copy($value);
        $mutate($reader === 'operations.status' ? $invalid->data : $invalid->data->receipt);
        $add('cancellation-'.$label, $reader, 'output', $invalid, true, false);
    }
}
foreach (R::cancellationBindingCounterexamples() as $label => $mutate) {
    $unbound = $copy($cancellation);
    $mutate($unbound->data->result);
    $add(
        'cancellation-unbound-'.$label,
        'operations.result',
        'output',
        $unbound,
        true,
        true,
        'Neither the declared schema nor the pure record reader enforces this source/target relationship.',
    );
}

$encode = static fn (mixed $value): string => json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
Mockery::close();
echo json_encode([
    'qualification' => 'synthetic component/schema parity only; no authority or runtime execution',
    'registered_origins' => R::ORIGINS,
    'descriptor_bytes' => array_map(static fn (array $value) => strlen($encode($value)), $descriptors),
    'input_schema_bytes' => array_map(static fn (array $value) => strlen($encode($value['inputSchema'])), $descriptors),
    'output_schema_bytes' => array_map(static fn (array $value) => strlen($encode($value['outputSchema'])), $descriptors),
    'serialized' => array_map(static fn (array $value) => [
        'descriptor' => $encode($value), 'input' => $encode($value['inputSchema']), 'output' => $encode($value['outputSchema']),
    ], $descriptors),
    'descriptors' => $descriptors,
    'cases' => $cases,
], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
