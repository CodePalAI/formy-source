<?php

namespace Tests\Postgres;

use App\Models\Mcp\McpOperation;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Schemas\JsonValue;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Ramsey\Uuid\Uuid;
use Tests\Helpers\McpCancellationHttpTestCase;
use Tests\Helpers\McpOAuth;

final class McpCancellationConcurrencyTest extends McpCancellationHttpTestCase
{
    public function test_two_existing_controls_observe_one_stop_without_repeating_effect_fences(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, 'export', true);
        $first = $this->cancel($fixture, $source->receipt->operation_id);
        $second = $this->cancel($fixture, $source->receipt->operation_id);
        $firstDecision = $this->bind($fixture, $first);
        $secondDecision = $this->bind($fixture, $second);
        $this->approve($fixture, $firstDecision)->assertOk();
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $record = $origin->getAttributes();
        $effect = $origin->effects()->sole()->getAttributes();
        $firstResult = $this->controlResult($fixture, $first->receipt->operation_id);
        $this->approve($fixture, $secondDecision)->assertOk();
        $secondResult = $this->controlResult($fixture, $second->receipt->operation_id);
        $this->assertSame('already_requested', $secondResult->outcome);
        $this->assertSame(0, $secondResult->newly_cancelled_items);
        $this->assertFalse($secondResult->pending_approval_cancelled);
        $this->assertSame($record, $origin->fresh()->getAttributes());
        $this->assertSame($effect, $origin->effects()->sole()->getAttributes());
        $this->assertSame(JsonValue::canonical($firstResult), JsonValue::canonical($this->controlResult($fixture, $first->receipt->operation_id)));
    }

    #[DataProvider('originKinds')]
    public function test_source_commit_between_db0_discovery_and_roots_is_stale_and_requires_a_new_admission(string $kind): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, $kind);
        $sourceDecision = $this->bind($fixture, $source);
        $before = McpOperation::count();
        $worker = $this->startWorker('admit', [
            'access_token' => $fixture['tokens']['access_token'],
            'target_id' => $source->receipt->operation_id, 'key' => (string) Str::uuid(),
        ], 'before_root');
        $this->heldWorker($worker);
        $this->approve($fixture, $sourceDecision)->assertOk()->assertJsonPath('state', $kind === 'native' ? 'succeeded' : 'queued');
        $this->releaseWorker($worker);
        $result = $this->workerResult($worker);
        $this->assertSame(OperationFailure::StaleProposal->value, $result['error']);
        $this->assertSame($before, McpOperation::count());
        $this->assertSame($kind === 'native' ? 'succeeded' : 'queued', McpOperation::findOrFail($source->receipt->operation_id)->state);
        if ($kind !== 'native') {
            $new = $this->cancel($fixture, $source->receipt->operation_id);
            $this->assertSame('committed', $this->bind($fixture, $new)->preview->source_proof_mode);
        } else {
            $this->assertFailure(fn () => $this->cancel($fixture, $source->receipt->operation_id), OperationFailure::InvalidState);
        }
    }

    public function test_new_command_absence_is_lifecycle_serialized_and_two_admissions_return_one_real_record(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture);
        $before = $this->counts();
        $key = (string) Str::uuid();
        DB::beginTransaction();
        try {
            app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
            $workers = [];
            for ($index = 0; $index < 2; $index++) {
                $workers[] = $this->startWorker('admit', [
                    'access_token' => $fixture['tokens']['access_token'], 'target_id' => $source->receipt->operation_id, 'key' => $key,
                ]);
            }
            foreach ($workers as $worker) {
                $this->blockedWorker($worker);
            }
        } finally {
            DB::commit();
        }
        $one = $this->workerResult($workers[0]);
        $two = $this->workerResult($workers[1]);
        $this->assertNull($one['error']);
        $this->assertNull($two['error']);
        $this->assertSame($one['result'], $two['result']);
        $this->assertSame($before['operations'] + 1, $this->counts()['operations']);
        $this->assertSame($before['approvals'] + 1, $this->counts()['approvals']);
        $this->assertSame($before['effects'], $this->counts()['effects']);
        $this->assertSame($before['grants'], $this->counts()['grants']);
    }

    public function test_two_actual_browser_decisions_consume_one_control_and_do_not_invalidate_the_winner(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, 'export', true);
        $control = $this->cancel($fixture, $source->receipt->operation_id);
        $bound = $this->bind($fixture, $control);
        DB::beginTransaction();
        try {
            app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
            $one = $this->startWorker('approve', $this->decisionBody($fixture, $bound));
            $two = $this->startWorker('approve', $this->decisionBody($fixture, $bound));
            $this->blockedWorker($one);
            $this->blockedWorker($two);
        } finally {
            DB::commit();
        }
        $results = [$this->workerResult($one), $this->workerResult($two)];
        $codes = array_map(static fn ($value) => $value['result']['status'], $results);
        sort($codes);
        $this->assertSame([200, 409], $codes);
        $failure = array_values(array_filter($results, static fn ($value) => $value['result']['status'] !== 200))[0];
        $this->assertSame('approval_consumed', $failure['result']['body']['error']);
        $own = McpOperation::findOrFail($control->receipt->operation_id);
        $this->assertSame('succeeded', $own->state);
        $this->assertNull($own->cancel_requested_at);
        $this->assertNotNull($own->approval->consumed_at);
        $this->assertSame(1, $this->controlResult($fixture, $own->id)->newly_cancelled_items);
    }

    public function test_two_distinct_concurrent_controls_retry_only_prebody_same_mode_progress_and_commit_one_noop(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, 'export', true);
        $first = $this->cancel($fixture, $source->receipt->operation_id);
        $second = $this->cancel($fixture, $source->receipt->operation_id);
        $firstBound = $this->bind($fixture, $first);
        $secondBound = $this->bind($fixture, $second);
        DB::beginTransaction();
        try {
            app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
            $one = $this->startWorker('approve', $this->decisionBody($fixture, $firstBound));
            $two = $this->startWorker('approve', $this->decisionBody($fixture, $secondBound));
            $this->blockedWorker($one);
            $this->blockedWorker($two);
        } finally {
            DB::commit();
        }
        foreach ([$one, $two] as $worker) {
            $this->assertSame(200, $this->workerResult($worker)['result']['status']);
        }
        $results = [
            $this->controlResult($fixture, $first->receipt->operation_id),
            $this->controlResult($fixture, $second->receipt->operation_id),
        ];
        $outcomes = array_column($results, 'outcome');
        sort($outcomes);
        $this->assertSame(['already_requested', 'cancellation_requested'], $outcomes);
        $this->assertSame(1, array_sum(array_column($results, 'newly_cancelled_items')));
        $this->assertSame(1, McpOperation::findOrFail($source->receipt->operation_id)->effects()->sole()->fence);
    }

    public function test_revocation_before_the_serialized_point_blocks_control_commit_without_changing_the_form(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture);
        $control = $this->cancel($fixture, $source->receipt->operation_id);
        $bound = $this->bind($fixture, $control);
        $form = $fixture['form']->fresh()->getAttributes();
        $worker = $this->startWorker('approve', $this->decisionBody($fixture, $bound), 'before_root');
        $this->heldWorker($worker);
        app(McpRevocationService::class)->connection($fixture['tokens']['connection_id']);
        $this->releaseWorker($worker);
        $result = $this->workerResult($worker);
        $this->assertSame(OperationFailure::Revoked->value, $result['result']['body']['error']);
        $own = McpOperation::findOrFail($control->receipt->operation_id);
        $this->assertSame('revoked', $own->state);
        $this->assertNull($own->committed_at);
        $this->assertNull($own->approval->consumed_at);
        $this->assertFalse($own->executionGrant()->exists());
        $this->assertSame($form, $fixture['form']->fresh()->getAttributes());
    }

    public function test_real_worker_claim_waits_for_atomic_source_stop_and_never_crosses_the_new_fence(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, 'export', true);
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $effect = $origin->effects()->sole();
        $control = $this->cancel($fixture, $origin->id);
        $bound = $this->bind($fixture, $control);
        $stopper = $this->startWorker('approve', $this->decisionBody($fixture, $bound, $origin->id), 'after_stop');
        $this->heldWorker($stopper);
        $claimer = $this->startWorker('claim', ['effect_id' => $effect->id]);
        $this->blockedWorker($claimer);
        $this->assertNull($origin->fresh()->cancel_requested_at);
        $this->assertNull(McpOperation::findOrFail($control->receipt->operation_id)->approval->consumed_at);
        $this->releaseWorker($stopper);
        $this->assertSame(200, $this->workerResult($stopper)['result']['status']);
        $claim = $this->workerResult($claimer);
        $this->assertNull($claim['result']);
        $this->assertSame(OperationFailure::Revoked->value, $claim['error']);
        $this->assertSame(0, $effect->fresh()->attempts);
        $this->assertNull($effect->fresh()->send_started_at);
        $this->assertSame(1, $effect->fresh()->fence);
        $this->assertSame('cancelled', $origin->fresh()->state);
    }

    public function test_source_erasure_waits_for_authorized_projection_then_erases_the_dependent_without_old_locks(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture);
        $control = $this->cancel($fixture, $source->receipt->operation_id);
        $this->approve($fixture, $this->bind($fixture, $control))->assertOk();
        $holder = $this->startWorker('result', [
            'access_token' => $fixture['tokens']['access_token'], 'operation_id' => $control->receipt->operation_id,
        ], 'body');
        $this->heldWorker($holder);
        $eraser = $this->startWorker('erase', ['operation_id' => $source->receipt->operation_id]);
        $this->blockedWorker($eraser);
        $this->releaseWorker($holder);
        $this->assertSame('cancellation_requested', $this->workerResult($holder)['result']['result']['outcome']);
        $this->assertNull($this->workerResult($eraser)['error']);
        $this->assertNotNull(McpOperation::findOrFail($source->receipt->operation_id)->payload_pruned_at);
        $this->assertNotNull(McpOperation::findOrFail($control->receipt->operation_id)->payload_pruned_at);
        $this->assertFailure(fn () => $this->controlResult($fixture, $control->receipt->operation_id), OperationFailure::NotFound);
    }

    #[DataProvider('uuidOrders')]
    public function test_existing_source_control_pair_is_sorted_in_both_uuid_orders_before_browser_content(string $order): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, 'export', true);
        $id = ($order === 'before' ? '00000000-0000-4000-8000-' : 'ffffffff-ffff-4fff-bfff-')
            .sprintf('%012x', $fixture['user']->id);
        $key = (string) Str::uuid();
        $first = true;
        Str::createUuidsUsing(static function () use ($id, &$first) {
            if ($first) {
                $first = false;

                return Uuid::fromString($id);
            }

            return Uuid::uuid4();
        });
        try {
            $control = $this->cancel($fixture, $source->receipt->operation_id, $key);
        } finally {
            Str::createUuidsNormally();
        }
        $this->assertSame($id, $control->receipt->operation_id);
        $this->assertSame($order === 'before', strcmp($id, $source->receipt->operation_id) < 0);
        $bound = $this->bind($fixture, $control);
        $worker = $this->startWorker('approve', $this->decisionBody($fixture, $bound), 'body');
        $this->heldWorker($worker);
        $this->assertNull(McpOperation::findOrFail($id)->approval->consumed_at);
        $this->releaseWorker($worker);
        $result = $this->workerResult($worker);
        $this->assertSame(200, $result['result']['status']);
        $expected = [$source->receipt->operation_id, $id];
        sort($expected, SORT_STRING);
        $this->assertContains($expected, $result['pairs']);
        foreach ($result['pairs'] as $pair) {
            $sorted = $pair;
            sort($sorted, SORT_STRING);
            $this->assertSame($sorted, $pair);
        }
    }

    #[DataProvider('nativeWriters')]
    public function test_actual_native_owner_and_global_roots_remain_locked_through_retained_control_projection(string $action): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture);
        $control = $this->cancel($fixture, $source->receipt->operation_id);
        $this->approve($fixture, $this->bind($fixture, $control))->assertOk();
        $holder = $this->startWorker('result', [
            'access_token' => $fixture['tokens']['access_token'], 'operation_id' => $control->receipt->operation_id,
        ], 'body');
        $this->heldWorker($holder);
        $writer = $this->startWorker($action, ['user_id' => $fixture['user']->id]);
        $this->blockedWorker($writer);
        $this->releaseWorker($holder);
        $result = $this->workerResult($holder);
        $this->assertNull($result['error']);
        $this->assertSame('cancellation_requested', $result['result']['result']['outcome']);
        $this->assertNull($this->workerResult($writer)['error']);
        $this->assertFailure(fn () => $this->controlResult($fixture, $control->receipt->operation_id), OperationFailure::StaleProposal);
        $status = app(OperationLedger::class)->status(McpOAuth::context($fixture['tokens']['access_token']), $control->receipt->operation_id);
        $this->assertSame('succeeded', $status->state);
    }

    public static function originKinds(): array
    {
        return [['native'], ['export'], ['xlsx']];
    }

    public static function uuidOrders(): array
    {
        return [['before'], ['after']];
    }

    public static function nativeWriters(): array
    {
        return ['actual owner writer' => ['grant'], 'actual global operator epoch' => ['advance']];
    }
}
