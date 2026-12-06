<?php

use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\SchemaValidator;
use Tests\Helpers\McpCancellationContracts as F;

it('publishes exactly two input fourteen preview six result and thirteen recorded receipt keys', function () {
    $validator = new SchemaValidator();
    expect($validator->validate(CancellationSchemas::input(), F::input()))->toEqual(F::input())
        ->and($validator->validate(CancellationSchemas::preview(), F::preview()))->toEqual(F::preview())
        ->and($validator->validate(CancellationSchemas::result(), F::result()))->toEqual(F::result())
        ->and(CancellationSchemas::input()->properties)->toHaveCount(2)
        ->and(CancellationSchemas::preview()->properties)->toHaveCount(14)
        ->and(CancellationSchemas::result()->properties)->toHaveCount(6)
        ->and(CancellationSchemas::result()->properties['target_receipt_at_commit']->properties)->toHaveCount(13);
    foreach ([CancellationSchemas::input(), CancellationSchemas::preview(), CancellationSchemas::result()] as $schema) {
        expect($schema->jsonSchema()['additionalProperties'])->toBeFalse()
            ->and($schema->required)->toBe(array_keys($schema->properties));
    }
});

it('rejects non-object unclosed coerced or identity-substituted cancellation input', function (mixed $value) {
    expect(fn () => (new SchemaValidator())->validate(CancellationSchemas::input(), $value))->toThrow(ContractViolation::class);
})->with([
    'list' => [[]],
    'associative array' => [['operation_id' => F::TARGET, 'idempotency_key' => F::KEY]],
    'null' => [null],
    'extra approval' => [(object) ['operation_id' => F::TARGET, 'idempotency_key' => F::KEY, 'approved' => true]],
    'missing idempotency' => [(object) ['operation_id' => F::TARGET]],
    'numeric target' => [(object) ['operation_id' => 1, 'idempotency_key' => F::KEY]],
    'target newline' => [(object) ['operation_id' => F::TARGET."\n", 'idempotency_key' => F::KEY]],
    'arbitrary key' => [(object) ['operation_id' => F::TARGET, 'idempotency_key' => 'arbitrary-key-0001']],
]);

it('rejects widening the closed preview or its finite origin and count bounds', function (string $field, mixed $value) {
    $preview = F::preview([$field => $value]);
    expect(fn () => (new SchemaValidator())->validate(CancellationSchemas::preview(), $preview))->toThrow(ContractViolation::class);
})->with([
    ['kind', 'arbitrary_action'], ['version', 2], ['operation_type', 'operations.result'],
    ['operation_version', 0], ['target_operation_type', 'operations.cancel'], ['target_operation_version', 2],
    ['source_proof_mode', 'automatic'], ['observed_state', 'succeeded'], ['planned_items', 501],
    ['planned_items', -1], ['max_unstarted_items', 1.0], ['max_unstarted_items', '1'],
    ['pending_approval_included', 'false'], ['warnings', ['no_rollback']],
    ['expires_no_later_than', '2030-01-02T03:04:05+00:00'], ['cost', (object) ['amount_minor' => 0]],
]);

it('rejects a rollback promise or widened result shape', function (string $field, mixed $value) {
    expect(fn () => (new SchemaValidator())->validate(CancellationSchemas::result(), F::result([$field => $value])))
        ->toThrow(ContractViolation::class);
})->with([
    ['rollback', 'performed'], ['outcome', 'all_effects_stopped'], ['newly_cancelled_items', 501],
    ['newly_cancelled_items', '1'], ['pending_approval_cancelled', 1], ['result_kind', 'current_status'],
]);

it('keeps in-flight accepted and uncertain target snapshots representable without a recall claim', function (string $state, string $count) {
    $receipt = [
        'state' => $state, 'outcomes' => [(object) ['item_id' => 1, 'state' => $state, 'code' => $state === 'uncertain' ? 'unknown_effect' : null]],
    ];
    if ($count !== '') {
        $receipt[$count] = 1;
    }
    $result = F::result(['newly_cancelled_items' => 0], $receipt);
    expect((new SchemaValidator())->validate(CancellationSchemas::result(), $result))->toEqual($result)
        ->and($result->rollback)->toBe('not_performed');
})->with([['running', ''], ['accepted', 'accepted'], ['uncertain', 'uncertain']]);
