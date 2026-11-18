<?php

use App\Models\Mcp\McpOperation;
use App\Models\UserWorkspace;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationTransitions;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\JobState;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\ReceiptSchemas;
use App\Service\Mcp\Schemas\SchemaValidator;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpOAuth;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpOperations::configure();
    McpOperations::schema();
});

it('persists an encrypted immutable proposal without domain or provider effects', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    $operation = McpOperations::operation($started);

    expect($started->receipt->state)->toBe('awaiting_approval')
        ->and($started->approval->url)->toStartWith('https://formy.example.test/settings/mcp/approvals/')
        ->and($operation->effects()->count())->toBe(0)
        ->and(DB::table('mcp_test_commits')->count())->toBe(0)
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(0);
    foreach (['request_ciphertext', 'proposal_ciphertext', 'credential_ciphertext'] as $column) {
        expect($operation->{$column})->not->toContain('synthetic-private-value');
    }
    expect(array_keys($operation->toArray()))->toBe(['id', 'state', 'created_at', 'updated_at']);
    expect(app(McpCredentialValidator::class)->fromReference(app(StoredOperation::class)->reference($operation))->identifiers())
        ->toBe($fixture['context']->identifiers());
    Http::assertNothingSent();
    Queue::assertNotPushed(\App\Jobs\Mcp\ExecuteMcpEffect::class);
});

it('commits direct database operations and returns one authorized durable receipt on repeat', function () {
    $fixture = McpOperations::fixture();
    $first = McpOperations::start($fixture, operation: 'forms.fields.draft');
    $second = McpOperations::start($fixture, operation: 'forms.fields.draft');

    expect($first->approval)->toBeNull()
        ->and($first->receipt->state)->toBe('succeeded')
        ->and($second)->toEqual($first)
        ->and(DB::table('mcp_test_commits')->count())->toBe(1);
    $result = app(OperationLedger::class)->result($fixture['context'], $first->receipt->operation_id);
    expect($result->result)->toEqual((object) ['recorded_operation_id' => $first->receipt->operation_id])
        ->and(json_encode($result, JSON_THROW_ON_ERROR))->not->toContain('synthetic-private');
    app(SchemaValidator::class)->validate(ReceiptSchemas::job(['forms.fields.draft']), $result->receipt);
});

it('treats canonical key ordering as equal but conflicts on changed semantic payload types', function (mixed $left, mixed $right) {
    $fixture = McpOperations::fixture();
    $base = ['form_id' => $fixture['form']->id, 'value' => 'synthetic-private-value'];
    McpOperations::start($fixture, arguments: (object) [...$base, 'shape' => $left]);
    expect(fn () => McpOperations::start($fixture, arguments: (object) [...$base, 'shape' => $right]))
        ->toThrow(OperationException::class, ErrorCode::IdempotencyConflict->message());
    expect(McpOperation::query()->count())->toBe(1);
})->with([
    [(object) [], []], [1, 1.0], ['1', 1], [[1, 2], [2, 1]], [(object) ['a' => null], (object) []],
]);

it('uses canonical semantic request hashing rather than raw JSON ordering', function () {
    $fixture = McpOperations::fixture();
    $first = McpOperations::start($fixture, arguments: (object) [
        'form_id' => $fixture['form']->id, 'value' => 'same', 'shape' => (object) ['a' => 1, 'b' => []],
    ]);
    $second = McpOperations::start($fixture, arguments: (object) [
        'shape' => (object) ['b' => [], 'a' => 1], 'value' => 'same', 'form_id' => $fixture['form']->id,
    ]);
    expect($second)->toEqual($first);
});

it('enforces database scoped idempotency uniqueness independently of service prechecks', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::operation(McpOperations::start($fixture));
    $attributes = $operation->getAttributes();
    $attributes['id'] = (string) Str::uuid();
    expect(fn () => DB::table('mcp_operations')->insert($attributes))->toThrow(QueryException::class);
    expect(McpOperation::query()->count())->toBe(1);
});

it('scopes the same key to actor client immutable consent and canonical operation version', function () {
    $fixture = McpOperations::fixture();
    $one = McpOperations::start($fixture);
    $two = McpOperations::start($fixture, operation: 'forms.fields.draft');
    $other = McpOperations::fixture();
    $three = McpOperations::start($other);
    expect(array_unique([$one->receipt->operation_id, $two->receipt->operation_id, $three->receipt->operation_id]))->toHaveCount(3);
    expect(fn () => app(OperationLedger::class)->status($other['context'], $one->receipt->operation_id))
        ->toThrow(OperationException::class, ErrorCode::NotFound->message());
});

it('rechecks live authority on replay status and projected result', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture, operation: 'forms.fields.draft');
    app(McpRevocationService::class)->connection($fixture['tokens']['connection_id']);

    expect(fn () => McpOperations::start($fixture, operation: 'forms.fields.draft'))->toThrow(McpOAuthException::class)
        ->and(fn () => app(OperationLedger::class)->status($fixture['context'], $started->receipt->operation_id))->toThrow(McpOAuthException::class)
        ->and(fn () => app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id))->toThrow(McpOAuthException::class);
    expect(DB::table('mcp_test_commits')->count())->toBe(1);
});

it('blocks stale membership contexts instead of returning cached receipts', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    UserWorkspace::query()->where('user_id', $fixture['user']->id)->where('workspace_id', $fixture['workspace']->id)->delete();
    expect(fn () => app(OperationLedger::class)->status($fixture['context'], $started->receipt->operation_id))->toThrow(McpOAuthException::class);
});

it('keeps proposal hashes and encrypted semantic content immutable even for quiet model saves', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::operation(McpOperations::start($fixture));
    $operation->proposal_hash = str_repeat('a', 64);
    expect(fn () => $operation->saveQuietly())->toThrow(OperationException::class);
    $operation->refresh();
    $operation->proposal_ciphertext = 'replacement';
    expect(fn () => $operation->saveQuietly())->toThrow(OperationException::class);
});

it('rejects terminal state resurrection and a direct cancellation bypass', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture, operation: 'forms.fields.draft');
    $operation = McpOperations::operation($started);
    expect(fn () => OperationTransitions::move($operation, JobState::Queued))->toThrow(OperationException::class);
    expect(fn () => app(OperationLedger::class)->cancel($fixture['context'], $operation->id, 'cancel-key-000001'))
        ->toThrow(OperationException::class, 'The operation implementation is unavailable.');
    expect($operation->fresh()->state)->toBe('succeeded');
});

it('does not retain a ledger row when a direct domain transaction rolls back', function () {
    $fixture = McpOperations::fixture();
    config(['mcp_test.fail_commit' => true]);
    expect(fn () => McpOperations::start($fixture, operation: 'forms.fields.draft'))->toThrow(RuntimeException::class);
    expect(McpOperation::query()->count())->toBe(0)
        ->and(DB::table('mcp_test_commits')->count())->toBe(0);
});

it('gives distinct immutable consents for the same actor and client distinct idempotency scopes', function () {
    $fixture = McpOperations::fixture();
    $first = McpOperations::start($fixture);
    $grants = McpOperations::grants();
    $tokens = McpOAuth::tokens($fixture['client'], $fixture['browser'], [
        'account_grants' => [], 'workspaces' => [[
            'workspace_id' => $fixture['workspace']->id, 'grants' => $grants, 'forms' => null,
        ]],
    ], ['scope' => 'mcp:use '.implode(' ', $grants)]);
    $fixture['context'] = McpOAuth::context($tokens['access_token']);
    $second = McpOperations::start($fixture);
    expect($second->receipt->operation_id)->not->toBe($first->receipt->operation_id)
        ->and(McpOperations::operation($second)->idempotency_scope)->not->toBe(McpOperations::operation($first)->idempotency_scope);
});

it('persists expired approval state on authorized receipt replay rather than returning a dead handoff', function () {
    config(['mcp-operations.approval_seconds' => 60]);
    $fixture = McpOperations::fixture();
    $first = McpOperations::start($fixture);
    $this->travel(61)->seconds();
    $replay = McpOperations::start($fixture);
    expect($replay->receipt->operation_id)->toBe($first->receipt->operation_id)
        ->and($replay->receipt->state)->toBe('expired')
        ->and($replay->approval)->toBeNull();
});
