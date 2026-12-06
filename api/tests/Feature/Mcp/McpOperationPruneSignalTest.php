<?php

use App\Events\Mcp\McpOperationPayloadPruned;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Operations\OperationMaintenance;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpOperations::configure(durable: true);
    McpOperations::schema();
});

it('emits one identifier-only cleanup hint after the outer commit and durable ciphertext erasure', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $seen = [];
    Event::listen(McpOperationPayloadPruned::class, static function (McpOperationPayloadPruned $event) use (&$seen): void {
        $current = McpOperation::findOrFail($event->operationId);
        $seen[] = [
            'event' => get_object_vars($event),
            'level' => DB::transactionLevel(),
            'pruned' => $current->payload_pruned_at !== null,
            'ciphertext' => $current->executionGrant->payload_ciphertext,
        ];
    });
    DB::beginTransaction();
    app(OperationMaintenance::class)->erase($operation);
    expect($seen)->toBe([]);
    DB::commit();
    expect($seen)->toBe([[
        'event' => ['operationId' => $operation->id], 'level' => 0, 'pruned' => true, 'ciphertext' => null,
    ]]);
    app(OperationMaintenance::class)->erase($operation->fresh());
    expect($seen)->toHaveCount(1);
});

it('discards rolled-back cleanup hints and emits the committed retry exactly once', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    Event::fake([McpOperationPayloadPruned::class]);
    DB::beginTransaction();
    app(OperationMaintenance::class)->erase($operation);
    Event::assertNotDispatched(McpOperationPayloadPruned::class);
    DB::rollBack();
    Event::assertNotDispatched(McpOperationPayloadPruned::class);
    expect($operation->fresh()->payload_pruned_at)->toBeNull()
        ->and($operation->fresh()->executionGrant->payload_ciphertext)->not->toBeNull();
    app(OperationMaintenance::class)->erase($operation->fresh());
    Event::assertDispatchedTimes(McpOperationPayloadPruned::class, 1);
});

it('uses the same committed hint for retention pruning without granting listener authority', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    Event::fake([McpOperationPayloadPruned::class]);
    $this->travelTo($operation->retain_until);
    expect(app(OperationMaintenance::class)->run()['pruned'])->toBe(1);
    Event::assertDispatched(McpOperationPayloadPruned::class, fn ($event) => get_object_vars($event) === ['operationId' => $operation->id]);
    app(OperationMaintenance::class)->run();
    Event::assertDispatchedTimes(McpOperationPayloadPruned::class, 1);
});
