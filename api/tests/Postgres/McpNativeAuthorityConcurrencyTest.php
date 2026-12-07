<?php

namespace Tests\Postgres;

use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use Illuminate\Support\Facades\DB;
use Tests\Helpers\McpNativeAuthority;
use Tests\Helpers\McpOperations;
use Tests\Helpers\NativeEntitlementPostgresTestCase;

final class McpNativeAuthorityConcurrencyTest extends NativeEntitlementPostgresTestCase
{
    protected bool $durable = true;

    protected function setUp(): void
    {
        parent::setUp();
        McpNativeAuthority::configure(bootstrap: false);
    }

    public function test_native_projection_holds_owner_roots_through_the_real_database_commit(): void
    {
        $fixture = $this->fixture();
        $owner = User::factory()->create();
        $fixture['workspace']->users()->attach($owner, ['role' => 'admin']);
        app(AdminSubscriptionService::class)->grantTier($owner, 'pro', 30);
        $holder = $this->startWorkers([['mcp_hold_projected', $this->startBody($fixture)]])[0];
        $this->assertHolding($holder);
        $writers = $this->startWorkers([['grant', ['user_id' => $owner->id, 'tier' => 'pro']]]);
        $this->assertBlocked($writers);
        $this->assertSame(0, $this->commits($fixture['user']));
        $this->assertSame(1, $fixture['form']->fresh()->definition_revision);
        $this->releaseWorker($holder);
        $result = $this->results([$holder])[0];
        $this->results($writers);
        $this->assertSame(2, $result['result']['result']['recorded_revision']);
        $this->assertSame(1, $result['native_calls']['commit']);
        $this->assertSame(1, $this->commits($fixture['user']));
        $operationId = $result['result']['receipt']['operation_id'];
        $reads = $this->startWorkers([
            ['mcp_result', [...$this->startBody($fixture), 'operation_id' => $operationId]],
            ['mcp_status', [...$this->startBody($fixture), 'operation_id' => $operationId]],
        ]);
        $reads = $this->results($reads);
        $this->assertSame('stale_proposal', $reads[0]['error']);
        $this->assertSame([], $reads[0]['native_calls']);
        $this->assertSame('succeeded', $reads[1]['result']['state']);
        $this->assertSame([], $reads[1]['native_calls']);
        foreach (EntitlementProfile::cases() as $profile) {
            $this->assertFalse(app(NativeEntitlementCapabilities::class)->supports($profile));
        }
    }

    public function test_retained_replay_locks_native_roots_without_repeating_a_mutation(): void
    {
        $fixture = $this->fixture();
        $body = $this->startBody($fixture);
        $first = app(OperationLedger::class)->startDurableProjected(
            $fixture['context'],
            'forms.fields.draft',
            (object) $body['arguments'],
            $body['key'],
        );
        $holder = $this->startWorkers([['mcp_hold_projected', $body]])[0];
        $this->assertHolding($holder);
        $writers = $this->startWorkers([['grant', ['user_id' => $fixture['user']->id, 'tier' => 'pro']]]);
        $this->assertBlocked($writers);
        $this->releaseWorker($holder);
        $result = $this->results([$holder])[0];
        $this->results($writers);
        $this->assertSame($first->receipt->operation_id, $result['result']['receipt']['operation_id']);
        $this->assertSame(2, $result['result']['result']['recorded_revision']);
        $this->assertArrayNotHasKey('commit', $result['native_calls']);
        $this->assertArrayNotHasKey('prepare', $result['native_calls']);
        $this->assertArrayNotHasKey('authorize', $result['native_calls']);
        $this->assertGreaterThanOrEqual(1, $result['native_calls']['authorize_retained']);
        $this->assertSame(1, $this->commits($fixture['user']));
        $this->assertSame(2, $fixture['form']->fresh()->definition_revision);
    }

    public function test_simultaneous_native_admissions_retry_discovery_without_replaying_domain_work(): void
    {
        $fixture = $this->fixture();
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
        $workers = $this->startWorkers(array_fill(0, 2, ['mcp_projected', $this->startBody($fixture)]));
        $this->assertBlocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertSame($results[0]['result']['receipt']['operation_id'], $results[1]['result']['receipt']['operation_id']);
        $this->assertSame(1, array_sum(array_map(static fn ($value) => $value['native_calls']['commit'] ?? 0, $results)));
        $this->assertSame(1, array_sum(array_map(static fn ($value) => $value['native_calls']['prepare'] ?? 0, $results)));
        $this->assertSame(1, $this->commits($fixture['user']));
        $this->assertSame(2, $fixture['form']->fresh()->definition_revision);
    }

    public function test_native_history_change_rejects_browser_approval_before_effectful_hooks(): void
    {
        $fixture = $this->fixture();
        $started = McpOperations::startDurable($fixture);
        $decision = $this->decisionBody($fixture, $started);
        $hash = McpOperations::operation($started)->proposal_hash;
        app(AdminSubscriptionService::class)->grantTier($fixture['user'], 'pro', 30);
        $workers = $this->startWorkers([['mcp_decision', $decision]]);
        $result = $this->results($workers)[0];
        $this->assertSame(409, $result['result']['status']);
        $this->assertSame('stale_proposal', $result['result']['body']['error']);
        $this->assertSame([], $result['native_calls']);
        $operation = McpOperations::operation($started);
        $this->assertSame('stale', $operation->state);
        $this->assertSame($hash, $operation->proposal_hash);
        $this->assertNull($operation->committed_at);
        $this->assertSame(0, $this->commits($fixture['user']));
    }

    public function test_worker_claim_holds_the_same_native_owner_and_global_prefix(): void
    {
        $fixture = $this->fixture();
        $started = McpOperations::startDurable($fixture);
        $decision = $this->decisionBody($fixture, $started);
        $this->assertSame(200, $this->browser($fixture['browser'], '/mcp/approvals/'.$decision['approval_id'].'/decision', $decision['body'])['status']);
        $operation = McpOperations::operation($started);
        $effect = $operation->effects()->firstOrFail();
        $holder = $this->startWorkers([['mcp_hold_claim', ['operation_id' => $operation->id, 'effect_id' => $effect->id]]])[0];
        $this->assertHolding($holder);
        $unrelated = User::factory()->create();
        $writers = $this->startWorkers([['flag', ['user_id' => $unrelated->id, 'enabled' => true]]]);
        $this->assertBlocked($writers);
        $this->releaseWorker($holder);
        $result = $this->results([$holder])[0];
        $this->results($writers);
        $this->assertSame($effect->id, $result['result']['effectId']);
        $this->assertSame(1, $result['native_calls']['dispatch']);
        $this->assertSame('running', $operation->fresh()->state);
    }

    public function test_concealed_preflight_denies_a_foreign_target_without_waiting_on_its_roots(): void
    {
        $fixture = $this->fixture();
        $victim = $this->fixture();
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($victim['user']->id);
        $body = $this->startBody($fixture);
        $body['arguments']['form_id'] = $victim['form']->id;
        $workers = $this->startWorkers([['mcp_projected', $body]]);
        $result = $this->results($workers)[0];
        $this->assertSame('not_found', $result['error']);
        $this->assertSame([], $result['native_calls']);
        $this->assertSame(0, McpOperation::where('user_id', $fixture['user']->id)->count());
        DB::rollBack();
    }

    private function commits(User $user): int
    {
        return DB::table('mcp_test_commits')->join('mcp_operations', 'mcp_operations.id', '=', 'mcp_test_commits.operation_id')
            ->where('mcp_operations.user_id', $user->id)->count();
    }
}
