<?php

use App\Service\Mcp\Cancellation\CancellationPlan;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\Cancellation\CancellationPreviewContract;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\JsonValue;
use Tests\Helpers\McpCancellationContracts as F;
use Tests\TestCase;

uses(TestCase::class);

it('retains an immutable minimal source binding and a distinct canonical source requirement hash', function () {
    $proposal = F::proposal();
    $plan = CancellationPlan::fromProposal($proposal);
    expect(JsonValue::canonical($plan->proposal()->value()))->toBe(JsonValue::canonical($proposal->value()))
        ->and($plan->proposal()->effects)->toBe([])
        ->and($plan->proposal()->rowIds)->toBe([])
        ->and($plan->proposal()->recipientIds)->toBe([])
        ->and($plan->proposal()->cost)->toBeNull()
        ->and($plan->proposal()->destination)->toBeNull()
        ->and($plan->result(F::result()))->toEqual(F::result());
    $proposal->changes->source->requirements->targets[0]->field_ids = [];
    expect($plan->source()->requirements->targets[0]->field_ids)->toBe(['name']);
});

it('refuses tampered requirements bounds preview modes or copied provider material', function (string $case) {
    $proposal = F::proposal();
    match ($case) {
        'requirements' => $proposal->changes->source->requirements->targets[0]->field_ids = [],
        'expiry' => $proposal->changes->source->expires_at = '2030-01-03T00:00:00Z',
        'mode' => $proposal->changes->preview->source_proof_mode = 'pending',
        'pending state' => $proposal->changes->preview->observed_state = 'awaiting_approval',
        'scope bound' => $proposal->changes->preview->max_unstarted_items = 2,
        'warnings order' => $proposal->changes->preview->warnings = array_reverse($proposal->changes->preview->warnings),
        'effect universe' => $proposal->changes->source->effect_keys[0] = str_repeat('f', 64),
        'provider payload' => $proposal->changes->source->provider_payload = (object) ['secret' => 'PRIVATE_CANARY'],
    };
    expect(fn () => CancellationPlan::fromProposal($proposal))->toThrow(
        $case === 'provider payload' ? ContractViolation::class : OperationException::class,
    );
})->with(['requirements', 'expiry', 'mode', 'pending state', 'scope bound', 'warnings order', 'effect universe', 'provider payload']);

it('binds historical results to the preview rather than a substituted target or rollback', function (string $case) {
    $plan = CancellationPlan::fromProposal(F::proposal());
    $result = F::result();
    match ($case) {
        'target' => $result->target_operation_id = F::KEY,
        'target type' => $result->target_receipt_at_commit->operation_type = 'forms.trash',
        'count' => $result->newly_cancelled_items = 2,
        'pending flag' => $result->pending_approval_cancelled = true,
        'noop count' => $result->outcome = 'already_requested',
        'request marker' => $result->target_receipt_at_commit->cancel_requested = false,
        'receipt total' => $result->target_receipt_at_commit->total = 2,
        'truncation' => $result->target_receipt_at_commit->outcomes_truncated = true,
        'extra artifact' => $result->target_receipt_at_commit->artifact_ids = [F::KEY],
    };
    expect(fn () => $plan->result($result))->toThrow(OperationException::class);
})->with(['target', 'target type', 'count', 'pending flag', 'noop count', 'request marker', 'receipt total', 'truncation', 'extra artifact']);

it('accepts explicit no-op snapshots without manufacturing a new cancellation transition', function () {
    $plan = CancellationPlan::fromProposal(F::proposal());
    $already = F::result(['outcome' => 'already_requested', 'newly_cancelled_items' => 0]);
    $complete = F::result(['outcome' => 'no_unstarted_work', 'newly_cancelled_items' => 0], [
        'state' => 'succeeded', 'completed' => 1, 'cancel_requested' => false,
        'outcomes' => [(object) ['item_id' => 1, 'state' => 'succeeded', 'code' => null]],
    ]);
    expect($plan->result($already))->toEqual($already)
        ->and($plan->result($complete))->toEqual($complete);
});

it('requires exact preview correspondence and preserves empty objects versus arrays', function () {
    $proposal = F::proposal();
    $preview = new CancellationPreviewContract();
    $preview->assertBindings(F::preview(), $proposal);
    expect(fn () => $preview->assertBindings(F::preview(['planned_items' => 0]), $proposal))->toThrow(ContractViolation::class);
    $value = $proposal->value();
    $value->quota = [];
    expect(fn () => SemanticProposal::fromValue($value))->toThrow(TypeError::class);
});
