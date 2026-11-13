<?php

namespace Tests\Postgres;

use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OutboxWorker;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PDO;
use Tests\Helpers\McpOperationsPostgresTestCase;
use Tests\Helpers\McpOperations;

final class McpOperationsConcurrencyTest extends McpOperationsPostgresTestCase
{
    public function test_commit_time_stale_rollback_keeps_outer_locks_until_terminal_classification(): void
    {
        $this->assertCommitTimeStaleFencesContender();
    }

    public function test_simultaneous_equal_requests_share_one_database_operation(): void
    {
        $fixture = $this->fixture();
        DB::beginTransaction();
        User::query()->whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->startWorkers(array_fill(0, 3, ['start', $this->startBody($fixture)]));
        $this->assertBlocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $ids = array_map(fn ($result) => $result['result']['operation_id'], $results);
        $this->assertCount(1, array_unique($ids));
        $this->assertSame(1, McpOperation::query()->where('user_id', $fixture['user']->id)->count());
    }

    public function test_concurrent_changed_payload_cannot_reuse_a_key(): void
    {
        $fixture = $this->fixture();
        $changed = $this->startBody($fixture);
        $changed['arguments']['value'] = 'different';
        DB::beginTransaction();
        User::query()->whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->startWorkers([['start', $this->startBody($fixture)], ['start', $changed]]);
        $this->assertBlocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertCount(1, array_filter($results, fn ($result) => isset($result['result'])));
        $this->assertSame(['idempotency_conflict'], array_values(array_column($results, 'error')));
    }

    public function test_database_unique_constraint_blocks_duplicate_uncommitted_ledger_inserts(): void
    {
        $fixture = $this->fixture();
        $operation = McpOperations::operation(McpOperations::start($fixture));
        $attributes = $operation->getAttributes();
        $attributes['id'] = (string) Str::uuid();
        $attributes['idempotency_hash'] = hash('sha256', Str::random(32));
        DB::beginTransaction();
        DB::table('mcp_operations')->insert($attributes);
        $attributes['id'] = (string) Str::uuid();
        $workers = $this->startWorkers([['insert_operation', ['attributes' => $attributes]]]);
        $this->assertBlocked($workers);
        DB::commit();
        $result = $this->results($workers)[0];
        $this->assertSame('23505', $result['sqlstate']);
        $this->assertTrue($result['connection_usable']);
    }

    public function test_persisted_deadlines_and_due_queries_use_utc_even_on_a_non_utc_server(): void
    {
        $native = new PDO(
            'pgsql:host=127.0.0.1;port='.getenv('DB_PORT').';dbname='.getenv('DB_DATABASE'),
            getenv('DB_USERNAME'),
            getenv('DB_PASSWORD'),
            [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION],
        );
        $this->assertSame(getenv('MCP_TEST_PG_SERVER_TIMEZONE'), $native->query('SHOW TimeZone')->fetchColumn());
        $this->assertSame('UTC', DB::selectOne("SELECT current_setting('TimeZone') AS zone")->zone);
        $this->assertSame('UTC', config('database.connections.readonly.timezone'));
        $fixture = $this->fixture();
        $original = \Laravel\Passport\Passport::token()::class;
        \Laravel\Passport\Passport::useTokenModel(\Tests\Helpers\McpOffsetAccessToken::class);
        try {
            $started = McpOperations::start($fixture);
        } finally {
            \Laravel\Passport\Passport::useTokenModel($original);
        }
        $operation = McpOperations::operation($started);
        $token = \App\Models\Mcp\McpAccessToken::findOrFail($fixture['context']->tokenId);

        $this->assertNotNull($started->approval);
        $this->assertTrue($operation->expires_at->isFuture());
        $this->assertSame($token->expires_at->getTimestamp(), $operation->expires_at->getTimestamp());
        $this->assertLessThanOrEqual($token->expires_at->getTimestamp(), $operation->approval->expires_at->getTimestamp());
        $this->assertSame(0, McpOperation::whereKey($operation->id)->where('expires_at', '<=', now())->count());
        $this->assertSame(1, McpOperation::whereKey($operation->id)->where('expires_at', '<=', $operation->expires_at)->count());
        $this->assertSame(0, McpOperation::whereKey($operation->id)->where('expires_at', '<=', $operation->expires_at->subSecond())->count());
        $deadline = $operation->expires_at;
        try {
            \Carbon\Carbon::setTestNow($deadline->subSecond());
            \Carbon\CarbonImmutable::setTestNow($deadline->subSecond());
            $this->assertSame(0, McpOperation::whereKey($operation->id)->where('expires_at', '<=', now())->count());
            $this->assertSame(
                $fixture['user']->id,
                app(\App\Service\Mcp\Auth\McpCredentialValidator::class)->revalidate($fixture['context'])->actor()->id,
            );
            \Carbon\Carbon::setTestNow($deadline);
            \Carbon\CarbonImmutable::setTestNow($deadline);
            $this->assertSame(1, McpOperation::whereKey($operation->id)->where('expires_at', '<=', now())->count());
            $denied = false;
            try {
                app(\App\Service\Mcp\Auth\McpCredentialValidator::class)->revalidate($fixture['context']);
            } catch (\App\Service\Mcp\Auth\McpOAuthException $exception) {
                $this->assertSame('invalid_token', $exception->error);
                $denied = true;
            }
            $this->assertTrue($denied, 'A reference is not live at its exact original bearer expiry.');
        } finally {
            \Carbon\Carbon::setTestNow();
            \Carbon\CarbonImmutable::setTestNow();
        }
    }

    public function test_scheduled_effect_queries_and_claims_share_the_exact_utc_boundary(): void
    {
        $fixture = $this->fixture();
        $scheduled = \Carbon\CarbonImmutable::now()->addSeconds(60)->startOfSecond();
        $started = McpOperations::start($fixture, arguments: (object) [
            'form_id' => $fixture['form']->id, 'value' => 'synthetic-private-value',
            'scheduled_at' => $scheduled->format('Y-m-d\TH:i:s\Z'),
        ]);
        $decision = $this->decisionBody($fixture, $started);
        $response = $this->browser($fixture['browser'], '/mcp/approvals/'.$decision['approval_id'].'/decision', $decision['body']);
        $this->assertSame(200, $response['status']);
        $operation = McpOperations::operation($started);
        $effect = $operation->effects()->firstOrFail();
        $this->assertSame($scheduled->getTimestamp(), $effect->available_at->getTimestamp());
        try {
            \Carbon\Carbon::setTestNow($scheduled->subSecond());
            \Carbon\CarbonImmutable::setTestNow($scheduled->subSecond());
            $this->assertSame(0, $operation->effects()->where('available_at', '<=', now())->count());
            $this->assertNull(app(\App\Service\Mcp\Operations\OutboxWorker::class)->claim($effect->id));
            \Carbon\Carbon::setTestNow($scheduled);
            \Carbon\CarbonImmutable::setTestNow($scheduled);
            $this->assertSame(2, $operation->effects()->where('available_at', '<=', now())->count());
            $this->assertNotNull(app(\App\Service\Mcp\Operations\OutboxWorker::class)->claim($effect->id));
        } finally {
            \Carbon\Carbon::setTestNow();
            \Carbon\CarbonImmutable::setTestNow();
        }
    }

    public function test_real_handler_approval_decision_race_consumes_and_commits_once(): void
    {
        $fixture = $this->fixture();
        $started = McpOperations::start($fixture);
        $decision = $this->decisionBody($fixture, $started);
        DB::beginTransaction();
        User::query()->whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->startWorkers(array_fill(0, 2, ['decision', $decision]));
        $this->assertBlocked($workers);
        DB::commit();
        $results = array_column($this->results($workers), 'result');
        $statuses = array_column($results, 'status');
        sort($statuses);
        $this->assertSame([200, 409], $statuses);
        $this->assertSame(['approval_consumed'], array_values(array_filter(array_map(fn ($result) => $result['body']['error'] ?? null, $results))));
        $operation = McpOperations::operation($started);
        $this->assertSame('queued', $operation->state);
        $this->assertNotNull($operation->approval->consumed_at);
        $this->assertSame(1, DB::table('mcp_test_commits')->where('operation_id', $operation->id)->count());
        $this->assertSame(2, $operation->effects()->count());
    }

    public function test_revocation_committed_before_serialized_authorization_prevents_new_effects(): void
    {
        $fixture = $this->fixture();
        $started = McpOperations::start($fixture);
        $decision = $this->decisionBody($fixture, $started);
        DB::beginTransaction();
        User::query()->whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->startWorkers([['decision', $decision]]);
        $this->assertBlocked($workers);
        app(McpRevocationService::class)->connection($fixture['context']->identifiers()['connection_id']);
        DB::commit();
        $result = $this->results($workers)[0]['result'];
        $this->assertSame(403, $result['status']);
        $this->assertSame('revoked', $result['body']['error']);
        $operation = McpOperations::operation($started);
        $this->assertSame('revoked', $operation->state);
        $this->assertSame(0, $operation->effects()->count());
        $this->assertSame(0, DB::table('mcp_test_commits')->where('operation_id', $operation->id)->count());
    }

    public function test_concurrent_duplicate_queue_claims_have_one_unexpired_fence(): void
    {
        $fixture = $this->fixture();
        $operation = $this->approved($fixture);
        $effect = $operation->effects()->first();
        DB::beginTransaction();
        User::query()->whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->startWorkers(array_fill(0, 2, ['claim', ['effect_id' => $effect->id]]));
        $this->assertBlocked($workers);
        DB::commit();
        $claims = array_column($this->results($workers), 'result');
        $this->assertCount(1, array_filter($claims));
        $this->assertSame(1, $effect->fresh()->attempts);
        $this->assertSame(1, $effect->fresh()->fence);
    }

    public function test_recovery_and_late_ack_race_cannot_resurrect_a_sending_lease(): void
    {
        $fixture = $this->fixture();
        $operation = $this->approved($fixture);
        $effect = $operation->effects()->first();
        $claim = app(OutboxWorker::class)->claim($effect->id);
        app(OutboxWorker::class)->beginSend($claim);
        $effect->refresh()->forceFill(['lease_until' => now()->subSecond()])->save();
        DB::beginTransaction();
        User::query()->whereKey($fixture['user']->id)->lockForUpdate()->firstOrFail();
        $workers = $this->startWorkers([
            ['recover', ['effect_id' => $effect->id]],
            ['complete', ['effect_id' => $effect->id, 'fence' => $claim->fence]],
        ]);
        $this->assertBlocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertSame(['lease_lost'], array_values(array_column($results, 'error')));
        $this->assertSame(EffectState::Uncertain, $effect->fresh()->state);
        $this->assertGreaterThan($claim->fence, $effect->fresh()->fence);
    }

    public function test_rollback_keeps_approval_reusable_and_drops_domain_and_outbox_writes(): void
    {
        $fixture = $this->fixture();
        $started = McpOperations::start($fixture);
        $decision = $this->decisionBody($fixture, $started);
        config(['mcp_test.fail_commit' => true]);
        $workers = $this->startWorkers([['decision', $decision]]);
        $result = $this->results($workers)[0]['result'];
        $this->assertSame(500, $result['status']);
        $this->assertStringNotContainsString('synthetic-private', json_encode($result, JSON_THROW_ON_ERROR));
        $operation = McpOperations::operation($started);
        $this->assertSame('awaiting_approval', $operation->state);
        $this->assertNull($operation->approval->consumed_at);
        $this->assertSame(0, $operation->effects()->count());
        $this->assertSame(0, DB::table('mcp_test_commits')->where('operation_id', $operation->id)->count());
    }

    public function test_persistent_effect_key_is_unique_during_competing_uncommitted_inserts(): void
    {
        $fixture = $this->fixture();
        $operation = $this->approved($fixture);
        $attributes = $operation->effects()->first()->getAttributes();
        $attributes['id'] = (string) Str::uuid();
        $attributes['effect_key'] = hash('sha256', Str::random(32));
        $attributes['position'] = 3;
        DB::beginTransaction();
        DB::table('mcp_outbox_effects')->insert($attributes);
        $attributes['id'] = (string) Str::uuid();
        $attributes['position'] = 4;
        $workers = $this->startWorkers([['insert_effect', ['attributes' => $attributes]]]);
        $this->assertBlocked($workers);
        DB::commit();
        $result = $this->results($workers)[0];
        $this->assertSame('23505', $result['sqlstate']);
        $this->assertTrue($result['connection_usable']);
        $this->assertSame(3, $operation->effects()->count());
    }

}
