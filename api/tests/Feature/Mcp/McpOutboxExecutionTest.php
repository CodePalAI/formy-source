<?php

use App\Jobs\Mcp\ExecuteMcpEffect;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use App\Service\Mcp\Operations\EffectOutcome;
use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationMaintenance;
use App\Service\Mcp\Operations\OutboxDispatcher;
use App\Service\Mcp\Operations\OutboxWorker;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\ReceiptSchemas;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\SchemaValidator;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpOperationTestExecutor;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpOperations::configure();
    McpOperations::schema();
    $this->executor = new McpOperationTestExecutor();
    app(EffectExecutors::class)->register('test.delivery', $this->executor);
});

it('executes committed frozen intents outside transactions and treats duplicate deliveries as no-ops', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    expect(DB::table('mcp_test_provider_effects')->count())->toBe(0);
    foreach ($operation->effects as $effect) {
        app(OutboxWorker::class)->run($effect->id);
        app(OutboxWorker::class)->run($effect->id);
    }
    expect($this->executor->calls)->toBe(2)
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(2);
    $receipt = app(OperationLedger::class)->status($fixture['context'], $operation->id);
    expect($receipt->state)->toBe('accepted')
        ->and($receipt->accepted)->toBe(2)->and($receipt->completed)->toBe(0);
    app(SchemaValidator::class)->validate(ReceiptSchemas::job(['sending.dispatch']), $receipt);
    McpOperations::assertReceipt($receipt);
});

it('never retries an uncertain after-send timeout and does not put private exceptions in logs', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $effect = McpOperations::operation($started)->effects()->first();
    $this->executor->behavior = 'timeout_after_send';
    $logger = Mockery::mock(\Psr\Log\LoggerInterface::class);
    $logger->shouldReceive('error')->once()->with('MCP effect processing failed.', [
        'effect_id' => $effect->id, 'failure_code' => 'provider_uncertain',
    ]);
    Log::shouldReceive('channel')->once()->with('exceptions')->andReturn($logger);
    app(OutboxWorker::class)->run($effect->id);
    app(OutboxWorker::class)->run($effect->id);
    expect($effect->fresh()->state)->toBe(EffectState::Uncertain)
        ->and($this->executor->calls)->toBe(1)
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(1);
});

it('retries only positive before-send evidence with finite attempts and durable backoff', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $effect = McpOperations::operation($started)->effects()->first();
    $this->executor->behavior = 'not_sent';
    foreach ([5, 30, 120] as $index => $delay) {
        app(OutboxWorker::class)->run($effect->id);
        expect($effect->fresh()->attempts)->toBe($index + 1);
        if ($index < 2) {
            expect($effect->fresh()->state)->toBe(EffectState::Pending);
            app(OutboxWorker::class)->run($effect->id);
            expect($this->executor->calls)->toBe($index + 1);
            $this->travel($delay + 1)->seconds();
        }
    }
    app(OutboxWorker::class)->run($effect->id);
    expect($effect->fresh()->state)->toBe(EffectState::Failed)
        ->and($this->executor->calls)->toBe(3)
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(0);
});

it('recovers a before-send crash with a new fence and refuses stale completion', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $effect = McpOperations::operation($started)->effects()->first();
    $worker = app(OutboxWorker::class);
    $first = $worker->claim($effect->id);
    $this->travel(91)->seconds();
    $worker->recover($effect->id);
    expect($effect->fresh()->state)->toBe(EffectState::Pending);
    $this->travel(6)->seconds();
    $second = $worker->claim($effect->id);
    expect($second->fence)->toBeGreaterThan($first->fence);
    expect(fn () => $worker->complete($first, new EffectOutcome(EffectState::Accepted, (object) [])))
        ->toThrow(OperationException::class, 'The worker no longer owns this attempt.');
    $invocation = $worker->beginSend($second);
    $worker->complete($second, $this->executor->execute($invocation));
    expect($effect->fresh()->state)->toBe(EffectState::Accepted)
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(1);
});

it('marks a crash after the send checkpoint uncertain without claiming a safe retry', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $effect = McpOperations::operation($started)->effects()->first();
    $worker = app(OutboxWorker::class);
    $claim = $worker->claim($effect->id);
    $invocation = $worker->beginSend($claim);
    $outcome = $this->executor->execute($invocation);
    $this->travel(91)->seconds();
    $worker->recover($effect->id);
    $worker->run($effect->id);
    expect(fn () => $worker->complete($claim, $outcome))->toThrow(OperationException::class);
    expect($effect->fresh()->state)->toBe(EffectState::Uncertain)
        ->and($this->executor->calls)->toBe(1)
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(1);
});

it('cancels pending and leased items without undoing accepted effects', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    $effects = $operation->effects;
    app(OutboxWorker::class)->run($effects[0]->id);
    $claim = app(OutboxWorker::class)->claim($effects[1]->id);
    app(OperationMaintenance::class)->invalidate($operation, OperationFailure::Cancelled);
    expect(app(OutboxWorker::class)->beginSend($claim))->toBeNull();
    $receipt = app(OperationLedger::class)->status($fixture['context'], $operation->id);
    expect($receipt->state)->toBe('accepted')
        ->and($receipt->cancel_requested)->toBeTrue()->and($receipt->accepted)->toBe(1)
        ->and($receipt->outcomes[1]->state)->toBe('cancelled')
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(1)
        ->and(DB::table('mcp_test_commits')->count())->toBe(1);
});

it('revalidates connection revocation after approval and stops all unstarted effects', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    app(McpRevocationService::class)->connection($fixture['tokens']['connection_id']);
    app(OutboxWorker::class)->run($operation->effects()->first()->id);
    expect($operation->fresh()->state)->toBe('revoked')
        ->and($operation->effects()->where('state', 'cancelled')->count())->toBe(2)
        ->and($this->executor->calls)->toBe(0)
        ->and(DB::table('mcp_test_commits')->count())->toBe(1);
});

it('does not send stale approved targets cost or destination at worker dispatch', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    DB::table('mcp_test_targets')->where('form_id', $fixture['form']->id)->update(['cost_minor' => 26]);
    app(OutboxWorker::class)->run($operation->effects()->first()->id);
    expect($operation->fresh()->state)->toBe('stale')
        ->and($this->executor->calls)->toBe(0);
});

it('honors the precise scheduled time and rejects schedules beyond original credential life', function () {
    $fixture = McpOperations::fixture();
    $args = (object) [
        'form_id' => $fixture['form']->id, 'value' => 'scheduled-test',
        'scheduled_at' => now()->addSeconds(60)->utc()->format('Y-m-d\TH:i:s\Z'),
    ];
    $started = McpOperations::start($fixture, arguments: $args);
    McpOperations::approve($fixture, $started)->assertOk();
    $effect = McpOperations::operation($started)->effects()->first();
    app(OutboxWorker::class)->run($effect->id);
    expect($this->executor->calls)->toBe(0);
    $this->travel(61)->seconds();
    app(OutboxWorker::class)->run($effect->id);
    expect($this->executor->calls)->toBe(1);
    $args->scheduled_at = now()->addHour()->utc()->format('Y-m-d\TH:i:s\Z');
    expect(fn () => McpOperations::start($fixture, 'operation-key-0002', arguments: $args))->toThrow(OperationException::class);
});

it('retains a dispatch intent after queue outage and reoffers it after the dispatch lease', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    $operation->effects()->update(['last_dispatched_at' => null]);
    $bus = Bus::getFacadeRoot();
    Bus::shouldReceive('dispatch')->twice()->andThrow(new RuntimeException('private-queue-credentials'));
    expect(app(OutboxDispatcher::class)->dispatch())->toBe(0)
        ->and($operation->effects()->where('state', 'pending')->count())->toBe(2);
    Bus::swap($bus);
    $this->travel(61)->seconds();
    expect(app(OutboxDispatcher::class)->dispatch())->toBe(2);
    Queue::assertPushed(ExecuteMcpEffect::class, 4);
});

it('prunes encrypted content but retains permanent duplicate and effect tombstones', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    foreach ($operation->effects as $effect) {
        app(OutboxWorker::class)->run($effect->id);
    }
    $this->travel(8)->days();
    $counts = app(OperationMaintenance::class)->run();
    expect($counts['pruned'])->toBe(1)
        ->and($operation->fresh()->proposal_ciphertext)->toBeNull()
        ->and($operation->fresh()->credential_ciphertext)->toBeNull()
        ->and($operation->effects()->whereNotNull('payload_ciphertext')->count())->toBe(0)
        ->and($operation->effects()->count())->toBe(2)
        ->and($operation->fresh()->idempotency_hash)->toHaveLength(64);
    expect(fn () => app(StoredOperation::class)->proposal($operation->fresh()))->toThrow(OperationException::class);
});

it('keeps queue payloads identifier-only and replaces failed-job exception chains with fixed errors', function () {
    $job = new ExecuteMcpEffect((string) Str::uuid());
    expect(serialize($job))->not->toContain('credential', 'private_value', 'password');
    try {
        $job->handle(app(McpPrivateExecution::class));
        test()->fail('Missing effect must fail its queue job.');
    } catch (McpPrivateExecutionFailure $exception) {
        expect($exception->getPrevious())->toBeNull()
            ->and($exception->getMessage())->toBe('MCP execution failed.')
            ->and((string) $exception)->not->toContain('ModelNotFoundException');
    }
});

it('erases deleted-actor content and fences an in-flight effect without fabricating provider rollback', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    $effect = $operation->effects()->first();
    $worker = app(OutboxWorker::class);
    $claim = $worker->claim($effect->id);
    $invocation = $worker->beginSend($claim);
    $accepted = $this->executor->execute($invocation);
    DB::table('mcp_operations')->where('id', $operation->id)->update(['user_id' => null]);
    $counts = app(OperationMaintenance::class)->run();
    expect($counts['erased'])->toBe(1)
        ->and($operation->fresh()->state)->toBe('uncertain')
        ->and($operation->fresh()->proposal_ciphertext)->toBeNull()
        ->and($effect->fresh()->payload_ciphertext)->toBeNull()
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(1);
    expect(fn () => $worker->complete($claim, $accepted))->toThrow(OperationException::class);
    expect($effect->fresh()->result_ciphertext)->toBeNull();
});

it('bounds a large frozen selection and returns only one hundred opaque item outcomes', function () {
    $fixture = McpOperations::fixture();
    DB::table('mcp_test_targets')->where('form_id', $fixture['form']->id)->update([
        'recipients' => json_encode(range(1, 500), JSON_THROW_ON_ERROR),
    ]);
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk()->assertJsonPath('total', 500)
        ->assertJsonPath('outcomes_truncated', true)->assertJsonCount(100, 'outcomes');
    $receipt = app(OperationLedger::class)->status($fixture['context'], $started->receipt->operation_id);
    expect($receipt->outcomes[99]->item_id)->toBe(100);
    McpOperations::assertReceipt($receipt);
    DB::table('mcp_test_targets')->where('form_id', $fixture['form']->id)->update([
        'recipients' => json_encode(range(1, 501), JSON_THROW_ON_ERROR),
    ]);
    expect(fn () => McpOperations::start($fixture, 'operation-key-0002'))->toThrow(OperationException::class);
});

it('emits shared semantically valid receipts for mixed terminal item outcomes', function (EffectState $second, string $state) {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    $worker = app(OutboxWorker::class);
    $effects = $operation->effects;
    foreach ([EffectState::Succeeded, $second] as $index => $outcome) {
        if ($outcome === EffectState::Cancelled) {
            app(OperationMaintenance::class)->invalidate($operation, OperationFailure::Cancelled);
            continue;
        }
        $claim = $worker->claim($effects[$index]->id);
        $worker->beginSend($claim);
        $worker->complete($claim, new EffectOutcome($outcome, (object) [], match ($outcome) {
            EffectState::Failed => OperationFailure::ProviderFailure,
            EffectState::Uncertain => OperationFailure::ProviderUncertain,
            default => null,
        }));
    }
    $receipt = app(OperationLedger::class)->status($fixture['context'], $operation->id);
    expect($receipt->state)->toBe($state)
        ->and($receipt->completed)->toBe($second === EffectState::Succeeded ? 2 : 1);
    McpOperations::assertReceipt($receipt);
})->with([
    [EffectState::Succeeded, 'succeeded'],
    [EffectState::Failed, 'partially_succeeded'],
    [EffectState::Cancelled, 'partially_succeeded'],
    [EffectState::Uncertain, 'uncertain'],
    [EffectState::Accepted, 'accepted'],
]);

it('fails closed for an unbound effect executor without pretending an external effect occurred', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    app()->instance(EffectExecutors::class, new EffectExecutors());
    $operation = McpOperations::operation($started);
    foreach ($operation->effects as $effect) {
        app(OutboxWorker::class)->run($effect->id);
        expect($effect->fresh()->failure_code)->toBe(OperationFailure::NotConfigured);
    }
    $receipt = app(OperationLedger::class)->status($fixture['context'], $operation->id);
    expect($receipt->state)->toBe('failed')->and($receipt->failed)->toBe(2)
        ->and($this->executor->calls)->toBe(0)
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(0)
        ->and(DB::table('mcp_test_commits')->count())->toBe(1);
    McpOperations::assertReceipt($receipt);
});

it('conceals erased content and does not recreate a proposal from its retained idempotency tombstone', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture, operation: 'forms.fields.draft');
    $operation = McpOperations::operation($started);
    app(OperationMaintenance::class)->erase($operation);
    foreach ([
        fn () => app(OperationLedger::class)->status($fixture['context'], $operation->id),
        fn () => app(OperationLedger::class)->result($fixture['context'], $operation->id),
        fn () => McpOperations::start($fixture, operation: 'forms.fields.draft'),
    ] as $read) {
        expect($read)->toThrow(OperationException::class, ErrorCode::NotFound->message());
    }
    expect($operation->fresh()->state)->toBe('succeeded')
        ->and($operation->fresh()->result_ciphertext)->toBeNull()
        ->and(DB::table('mcp_test_commits')->count())->toBe(1)
        ->and(DB::table('mcp_operations')->count())->toBe(1);
});

it('bounds execution to retention and erases an in-flight payload without waiting for lease recovery', function () {
    config(['mcp-operations.retention_seconds' => 60]);
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    expect($operation->expires_at->equalTo($operation->retain_until))->toBeTrue();
    $worker = app(OutboxWorker::class);
    $effect = $operation->effects()->first();
    $claim = $worker->claim($effect->id);
    $worker->beginSend($claim);
    $this->travel(61)->seconds();
    expect($effect->fresh()->lease_until->isFuture())->toBeTrue();
    $counts = app(OperationMaintenance::class)->run();
    expect($counts['pruned'])->toBe(1)
        ->and($operation->fresh()->state)->toBe('uncertain')
        ->and($operation->fresh()->credential_ciphertext)->toBeNull()
        ->and($effect->fresh()->payload_ciphertext)->toBeNull();
    expect(fn () => $worker->complete($claim, new EffectOutcome(EffectState::Accepted, (object) [])))
        ->toThrow(OperationException::class);
});
