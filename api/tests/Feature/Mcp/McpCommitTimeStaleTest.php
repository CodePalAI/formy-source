<?php

use App\Service\Mcp\Approvals\ApprovalState;
use Illuminate\Support\Facades\DB;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

it('rolls back a commit-time stale phase but persists terminal classification and verification accounting', function (bool $durable) {
    McpOperations::configure(durable: $durable);
    McpOperations::schema();
    $fixture = McpOperations::fixture();
    $started = $durable ? McpOperations::startDurable($fixture) : McpOperations::start($fixture);
    $bound = McpOperations::bind($fixture, $started);
    config(['mcp_test.stale_commit' => true]);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
    $operation = McpOperations::operation($started);
    expect($operation->state)->toBe('stale')
        ->and($operation->committed_at)->toBeNull()
        ->and($operation->result_ciphertext)->toBeNull()
        ->and($operation->approval->state)->toBe(ApprovalState::Stale)
        ->and($operation->approval->decision_attempts)->toBe(1)
        ->and($operation->approval->consumed_at)->toBeNull()
        ->and($operation->approval->decision_hash)->toBeNull()
        ->and($operation->approval->handoff_ciphertext)->toBeNull()
        ->and($operation->executionGrant()->exists())->toBeFalse()
        ->and($operation->effects()->count())->toBe(0)
        ->and(DB::table('mcp_test_commits')->count())->toBe(0)
        ->and(DB::transactionLevel())->toBe(0);
    config(['mcp_test.stale_commit' => false]);
    McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'approval_consumed');
    expect($operation->fresh()->state)->toBe('stale')->and(DB::table('mcp_test_commits')->count())->toBe(0);
})->with([false, true]);
