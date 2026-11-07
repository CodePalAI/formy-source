<?php

namespace Tests\Postgres;

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpRefreshFamily;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Auth\McpTokenService;
use App\Service\Mcp\Operations\OutboxWorker;
use App\Service\Mcp\Operations\EffectExecutors;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Nyholm\Psr7\ServerRequest;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperationTestExecutor;
use Tests\Helpers\McpOperationsPostgresTestCase;

final class McpExecutionGrantConcurrencyTest extends McpOperationsPostgresTestCase
{
    protected bool $durable = true;

    public function test_commit_time_stale_rollback_keeps_outer_locks_until_terminal_classification(): void
    {
        $this->assertCommitTimeStaleFencesContender();
    }

    public function test_genuine_competing_approvals_mint_one_grant_with_one_atomic_domain_commit(): void
    {
        $fixture = $this->fixture();
        $started = McpOperations::startDurable($fixture);
        $decision = $this->decisionBody($fixture, $started);
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
        $workers = $this->startWorkers(array_fill(0, 2, ['decision', $decision]));
        $this->assertBlocked($workers);
        DB::commit();
        $statuses = array_column(array_column($this->results($workers), 'result'), 'status');
        sort($statuses);
        $this->assertSame([200, 409], $statuses);
        $operation = McpOperations::operation($started);
        $this->assertSame(1, $operation->executionGrant()->count());
        $this->assertSame(1, DB::table('mcp_test_commits')->where('operation_id', $operation->id)->count());
        $this->assertSame(2, $operation->effects()->count());
        $this->assertNotNull($operation->approval->consumed_at);
    }

    public function test_revocation_winning_admission_prevents_approval_grant_and_domain_effect_commit(): void
    {
        $fixture = $this->fixture();
        $started = McpOperations::startDurable($fixture);
        $decision = $this->decisionBody($fixture, $started);
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
        $workers = $this->startWorkers([['decision', $decision]]);
        $this->assertBlocked($workers);
        app(McpRevocationService::class)->connection($fixture['context']->identifiers()['connection_id']);
        DB::commit();
        $response = $this->results($workers)[0]['result'];
        $this->assertSame(403, $response['status']);
        $this->assertSame('revoked', $response['body']['error']);
        $operation = McpOperations::operation($started);
        $this->assertNull($operation->executionGrant);
        $this->assertNull($operation->approval->consumed_at);
        $this->assertSame(0, $operation->effects()->count());
        $this->assertSame(0, DB::table('mcp_test_commits')->where('operation_id', $operation->id)->count());
    }

    public function test_ordinary_refresh_waits_for_an_authorized_phase_and_does_not_revoke_the_fixed_grant(): void
    {
        $fixture = $this->fixture();
        $operation = $this->approved($fixture);
        $grant = $operation->executionGrant;
        $deadline = $grant->expires_at->getTimestamp();
        $holder = $this->startWorkers([['hold_claim', [
            'operation_id' => $operation->id, 'effect_id' => $operation->effects()->firstOrFail()->id,
        ]]])[0];
        $this->assertHolding($holder);
        $refreshers = $this->startWorkers([['refresh', $this->refreshBody($fixture)]]);
        $this->assertBlocked($refreshers);
        $this->releaseWorker($holder);
        $this->assertNotNull($this->results([$holder])[0]['result']);
        $this->assertSame(200, $this->results($refreshers)[0]['result']);
        $this->assertTrue(McpAccessToken::findOrFail($fixture['context']->tokenId)->revoked);
        $this->assertSame(0, McpRefreshFamily::findOrFail($fixture['context']->familyId)->authority_revision);
        $this->assertNull($grant->fresh()->revoked_at);
        try {
            $time = CarbonImmutable::now()->addSeconds(301);
            Carbon::setTestNow($time);
            CarbonImmutable::setTestNow($time);
            $this->assertNotNull(app(OutboxWorker::class)->claim($operation->effects()->reorder('position', 'desc')->firstOrFail()->id));
            $this->assertSame($deadline, $grant->fresh()->expires_at->getTimestamp());
        } finally {
            Carbon::setTestNow();
            CarbonImmutable::setTestNow();
        }
    }

    public function test_scope_reduction_committed_before_a_waiting_worker_fences_the_operation(): void
    {
        $fixture = $this->fixture();
        $operation = $this->approved($fixture);
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
        $workers = $this->startWorkers([['claim', ['effect_id' => $operation->effects()->firstOrFail()->id]]]);
        $this->assertBlocked($workers);
        $this->assertSame(200, app(McpTokenService::class)->exchange(
            (new ServerRequest('POST', '/mcp/oauth/token'))->withParsedBody(
                $this->refreshBody($fixture) + ['scope' => 'mcp:use operations.read'],
            ),
        )->getStatusCode());
        DB::commit();
        $this->assertSame('revoked', $this->results($workers)[0]['error']);
        $this->assertSame(1, McpRefreshFamily::findOrFail($fixture['context']->familyId)->authority_revision);
        $this->assertNotNull($operation->fresh()->executionGrant->revoked_at);
    }

    public function test_access_revocation_waits_for_the_claim_and_prevents_its_separate_send_phase(): void
    {
        $fixture = $this->fixture();
        $operation = $this->approved($fixture);
        $effect = $operation->effects()->firstOrFail();
        $holder = $this->startWorkers([['hold_claim', ['operation_id' => $operation->id, 'effect_id' => $effect->id]]])[0];
        $this->assertHolding($holder);
        $revokers = $this->startWorkers([['revoke_access', ['token_id' => $fixture['context']->tokenId]]]);
        $this->assertBlocked($revokers);
        $this->releaseWorker($holder);
        $claim = $this->results([$holder])[0]['result'];
        $this->results($revokers);
        $senders = $this->startWorkers([['begin_send', ['effect_id' => $effect->id, 'fence' => $claim['fence']]]]);
        $this->assertSame('revoked', $this->results($senders)[0]['error']);
        $this->assertNull($effect->fresh()->send_started_at);
        $this->assertNull(McpRefreshFamily::findOrFail($fixture['context']->familyId)->revoked_at);
        $this->assertNotNull($operation->fresh()->executionGrant->revoked_at);
    }

    public function test_original_access_revocation_waits_for_a_retained_result_phase_then_fences_the_next_read(): void
    {
        [$fixture, $operation, $payload] = $this->retainedResultFixture();
        $holder = $this->startWorkers([['hold_result', $payload]])[0];
        $this->assertHolding($holder);
        $revokers = $this->startWorkers([['revoke_access', ['token_id' => $operation->executionGrant->source_token_id]]]);
        $this->assertBlocked($revokers);
        $this->releaseWorker($holder);
        $this->assertTrue($this->results([$holder])[0]['result']);
        $this->results($revokers);
        $this->assertNotNull($operation->fresh()->executionGrant->revoked_at);
        $this->assertSame($fixture['context']->tokenId, app(McpCredentialValidator::class)->revalidate($fixture['context'])->tokenId);
        $readers = $this->startWorkers([['result', $payload]]);
        $this->assertSame('revoked', $this->results($readers)[0]['error']);
    }

    public function test_original_access_revocation_winning_the_root_prevents_a_waiting_retained_result_read(): void
    {
        [$fixture, $operation, $payload] = $this->retainedResultFixture();
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
        app(McpRevocationService::class)->accessToken($operation->executionGrant->source_token_id);
        $readers = $this->startWorkers([['result', $payload]]);
        $this->assertBlocked($readers);
        DB::commit();
        $this->assertSame('revoked', $this->results($readers)[0]['error']);
        $this->assertSame($fixture['context']->tokenId, app(McpCredentialValidator::class)->revalidate($fixture['context'])->tokenId);
        $this->assertSame('succeeded', $operation->fresh()->state);
    }

    public function test_native_first_mfa_enrollment_cannot_pass_a_locked_worker_authorization_phase(): void
    {
        $fixture = $this->fixture();
        $this->assertNull($fixture['user']->twoFactorAuth->getKey());
        $operation = $this->approved($fixture);
        $holder = $this->startWorkers([['hold_claim', [
            'operation_id' => $operation->id, 'effect_id' => $operation->effects()->firstOrFail()->id,
        ]]])[0];
        $this->assertHolding($holder);
        $writers = $this->startWorkers([['mfa_enroll', ['user_id' => $fixture['user']->id]]]);
        $this->assertBlocked($writers);
        $this->releaseWorker($holder);
        $this->results([$holder]);
        $this->assertTrue($this->results($writers)[0]['result']);
        $next = $this->startWorkers([['claim', ['effect_id' => $operation->effects()->reorder('position', 'desc')->firstOrFail()->id]]]);
        $this->assertSame('revoked', $this->results($next)[0]['error']);
    }

    public function test_live_role_entitlement_and_client_rows_are_not_unlocked_authorization_snapshots(): void
    {
        foreach (['role', 'entitlement', 'client_retire'] as $kind) {
            $fixture = $this->fixture();
            $operation = $this->approved($fixture);
            $holder = $this->startWorkers([['hold_claim', [
                'operation_id' => $operation->id, 'effect_id' => $operation->effects()->firstOrFail()->id,
            ]]])[0];
            $this->assertHolding($holder);
            $writers = $this->startWorkers([[$kind, [
                'user_id' => $fixture['user']->id, 'workspace_id' => $fixture['workspace']->id,
                'client_id' => $fixture['context']->identifiers()['client_id'],
            ]]]);
            $this->assertBlocked($writers);
            $this->releaseWorker($holder);
            $this->results([$holder]);
            $this->assertSame(1, $this->results($writers)[0]['result']);
            $next = $this->startWorkers([['claim', ['effect_id' => $operation->effects()->reorder('position', 'desc')->firstOrFail()->id]]]);
            $this->assertSame('revoked', $this->results($next)[0]['error']);
        }
    }

    public function test_actual_authorization_row_writer_winning_the_lock_is_rechecked_after_waiting(): void
    {
        foreach (['role', 'entitlement', 'client'] as $kind) {
            $fixture = $this->fixture();
            $operation = $this->approved($fixture);
            DB::beginTransaction();
            match ($kind) {
                'role' => DB::table('user_workspace')->where('user_id', $fixture['user']->id)
                    ->where('workspace_id', $fixture['workspace']->id)->update(['role' => 'readonly']),
                'entitlement' => DB::table('mcp_test_entitlements')->where('workspace_id', $fixture['workspace']->id)
                    ->update(['entitled' => false, 'revision' => 2]),
                'client' => McpOAuthClient::whereKey($fixture['client']['client_id'])->update(['revoked' => true]),
            };
            $workers = $this->startWorkers([['claim', ['effect_id' => $operation->effects()->firstOrFail()->id]]]);
            $this->assertBlocked($workers);
            DB::commit();
            $this->assertSame('revoked', $this->results($workers)[0]['error']);
        }
    }

    public function test_real_shared_definition_writer_obeys_the_same_actor_prefix_without_a_user_fk_deadlock(): void
    {
        $fixture = $this->fixture();
        $operation = $this->approved($fixture);
        $holder = $this->startWorkers([['hold_claim', [
            'operation_id' => $operation->id, 'effect_id' => $operation->effects()->firstOrFail()->id,
        ]]])[0];
        $this->assertHolding($holder);
        $writers = $this->startWorkers([['definition', ['form_id' => $fixture['form']->id, 'user_id' => $fixture['user']->id]]]);
        $this->assertBlocked($writers);
        $this->releaseWorker($holder);
        $this->results([$holder]);
        $this->assertSame(2, $this->results($writers)[0]['result']);
        $this->assertSame(2, $fixture['form']->fresh()->definition_revision);
    }

    public function test_a_fixed_deadline_is_rechecked_at_the_next_phase_even_after_successful_claim(): void
    {
        $fixture = $this->fixture();
        $operation = $this->approved($fixture);
        $effect = $operation->effects()->firstOrFail();
        $claim = app(OutboxWorker::class)->claim($effect->id);
        $this->assertNotNull($claim);
        try {
            Carbon::setTestNow($operation->expires_at);
            CarbonImmutable::setTestNow($operation->expires_at);
            $this->assertNull(app(OutboxWorker::class)->beginSend($claim));
            $this->assertSame('expired', $operation->fresh()->state);
            $this->assertNull($effect->fresh()->send_started_at);
        } finally {
            Carbon::setTestNow();
            CarbonImmutable::setTestNow();
        }
    }

    public function test_competing_durable_claims_retain_one_fenced_lease(): void
    {
        $fixture = $this->fixture();
        $operation = $this->approved($fixture);
        $effect = $operation->effects()->firstOrFail();
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
        $workers = $this->startWorkers(array_fill(0, 2, ['claim', ['effect_id' => $effect->id]]));
        $this->assertBlocked($workers);
        DB::commit();
        $this->assertCount(1, array_filter(array_column($this->results($workers), 'result')));
        $this->assertSame(1, $effect->fresh()->fence);
        $this->assertSame(1, $effect->fresh()->attempts);
    }

    public function test_actual_grant_unique_index_fences_competing_uncommitted_operation_extensions(): void
    {
        $fixture = $this->fixture();
        $operation = $this->approved($fixture);
        $attributes = $operation->executionGrant->getAttributes();
        DB::beginTransaction();
        $operation->executionGrant()->delete();
        $attributes['id'] = (string) Str::uuid();
        DB::table('mcp_execution_grants')->insert($attributes);
        $attributes['id'] = (string) Str::uuid();
        $workers = $this->startWorkers([['insert_grant', ['attributes' => $attributes]]]);
        $this->assertBlocked($workers);
        DB::commit();
        $result = $this->results($workers)[0];
        $this->assertSame('23505', $result['sqlstate']);
        $this->assertTrue($result['connection_usable']);
        $this->assertSame(1, McpExecutionGrant::where('operation_id', $operation->id)->count());
    }

    private function retainedResultFixture(): array
    {
        $fixture = $this->fixture();
        $operation = $this->approved($fixture);
        $executor = new McpOperationTestExecutor();
        $executor->behavior = 'succeeded';
        app(EffectExecutors::class)->register('test.delivery', $executor);
        foreach ($operation->effects as $effect) {
            app(OutboxWorker::class)->run($effect->id);
        }
        $this->assertSame('succeeded', $operation->fresh()->state);
        $response = app(McpTokenService::class)->exchange(
            (new ServerRequest('POST', '/mcp/oauth/token'))->withParsedBody($this->refreshBody($fixture)),
        );
        $this->assertSame(200, $response->getStatusCode());
        $tokens = json_decode((string) $response->getBody(), true, 32, JSON_THROW_ON_ERROR);
        $fixture['context'] = McpOAuth::context($tokens['access_token']);

        return [$fixture, $operation, [
            'operation_id' => $operation->id,
            'reference' => get_object_vars(McpCredentialReference::fromContext($fixture['context'])),
        ]];
    }

    private function refreshBody(array $fixture): array
    {
        return [
            'grant_type' => 'refresh_token', 'client_id' => $fixture['client']['client_id'],
            'refresh_token' => $fixture['tokens']['refresh_token'], 'resource' => config('mcp.formy.resource_url'),
        ];
    }
}
