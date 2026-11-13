<?php

namespace Tests\Postgres;

use App\Events\Mcp\McpOperationPayloadPruned;
use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Approvals\ApprovalState;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityChanged;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpAuthoritySnapshot;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpExecutionBinding;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Cancellation\CancellationAdapter;
use App\Service\Mcp\Cancellation\CancellationPlan;
use App\Service\Mcp\Control\McpCancellationFrame;
use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationMaintenance;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\OutboxWorker;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\Helpers\McpCancellationHttpTestCase;
use Tests\Helpers\McpOAuth;

final class McpCancellationAuthorityTest extends McpCancellationHttpTestCase
{
    #[DataProvider('origins')]
    public function test_pending_source_stops_only_after_real_fresh_browser_approval_and_returns_immutable_zero_effect_control(string $kind): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, $kind);
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $before = $origin->getAttributes();
        $form = $fixture['form']->fresh()->getAttributes();
        $counts = $this->counts();
        $key = (string) Str::uuid();
        $started = $this->cancel($fixture, $origin->id, $key);
        $control = McpOperation::findOrFail($started->receipt->operation_id);
        $proposal = app(StoredOperation::class)->proposal($control);
        $plan = CancellationPlan::fromProposal($proposal);
        $this->assertSame($before, $origin->fresh()->getAttributes());
        $this->assertSame($origin->id, $control->subject_operation_id);
        $this->assertSame(1, $control->execution_authority_version);
        $this->assertTrue($control->expires_at->lte($origin->expires_at));
        $this->assertTrue($control->retain_until->lte($origin->retain_until));
        $this->assertSame('pending', $plan->source()->proof_mode);
        $this->assertSame($origin->execution_targets_hash, $plan->source()->requirements_hash);
        $this->assertNotSame($origin->execution_targets_hash, $control->execution_targets_hash);
        $this->assertSame($kind === 'native', $proposal->entitlementWitness !== null);
        $this->assertSame(0, $started->receipt->total);
        $this->assertNull($started->result);
        $this->assertSame($started->receipt->operation_id, $this->cancel($fixture, $origin->id, $key)->receipt->operation_id);
        $bound = $this->bind($fixture, $started);
        $this->assertSame('operation_cancellation', $bound->preview->kind);
        $this->assertSame(CancellationSchemas::WARNINGS, $bound->preview->warnings);
        $this->assertTrue($bound->preview->pending_approval_included);
        $this->assertSame(0, $bound->preview->max_unstarted_items);
        $this->assertSame($before, $origin->fresh()->getAttributes());
        $this->assertNull($control->fresh()->approval->consumed_at);
        $this->approve($fixture, $bound)->assertOk()->assertJsonPath('state', 'succeeded')->assertJsonPath('total', 0);
        $result = $this->controlResult($fixture, $control->id);
        $this->assertSame('cancellation_requested', $result->outcome);
        $this->assertTrue($result->pending_approval_cancelled);
        $this->assertSame(0, $result->newly_cancelled_items);
        $this->assertSame('cancelled', $result->target_receipt_at_commit->state);
        $this->assertSame(0, $result->target_receipt_at_commit->total);
        $this->assertSame('not_performed', $result->rollback);
        $this->assertSame(ApprovalState::Cancelled, $origin->fresh()->approval->state);
        $this->assertNull($origin->fresh()->approval->consumed_at);
        $this->assertFalse($origin->executionGrant()->exists());
        $this->assertNotNull($control->fresh()->approval->consumed_at);
        $this->assertNotNull($control->fresh()->executionGrant);
        $this->assertSame($counts['effects'], $this->counts()['effects']);
        $this->assertSame($counts['jobs'], $this->counts()['jobs']);
        $this->assertSame($form, $fixture['form']->fresh()->getAttributes());
        $repeated = $this->cancel($fixture, $origin->id, $key);
        $this->assertSame(JsonValue::canonical($result), JsonValue::canonical($repeated->result));
        $this->approve($fixture, $bound)->assertStatus(409)->assertJsonPath('error', 'approval_consumed');
        $this->assertFailure(fn () => $this->cancel($fixture, $origin->id), OperationFailure::InvalidState);
    }

    #[DataProvider('exportKinds')]
    public function test_committed_export_restores_its_real_sealed_grant_and_cancels_only_unstarted_work(string $kind): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, $kind, true);
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $grant = $origin->executionGrant->getAttributes();
        $effect = $origin->effects()->sole();
        $counts = $this->counts();
        $started = $this->cancel($fixture, $origin->id);
        $bound = $this->bind($fixture, $started);
        $this->assertSame('committed', $bound->preview->source_proof_mode);
        $this->assertSame('queued', $bound->preview->observed_state);
        $this->assertFalse($bound->preview->pending_approval_included);
        $this->assertSame(1, $bound->preview->max_unstarted_items);
        $this->approve($fixture, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
        $result = $this->controlResult($fixture, $started->receipt->operation_id);
        $this->assertSame('cancellation_requested', $result->outcome);
        $this->assertSame(1, $result->newly_cancelled_items);
        $this->assertFalse($result->pending_approval_cancelled);
        $this->assertSame('cancelled', $result->target_receipt_at_commit->state);
        $this->assertSame($grant, $origin->fresh()->executionGrant->getAttributes());
        $this->assertSame($effect->fence + 1, $effect->fresh()->fence);
        $this->assertSame($counts['effects'], $this->counts()['effects']);
        $this->assertSame($counts['jobs'], $this->counts()['jobs']);
        $this->assertSame(0, McpOperation::findOrFail($started->receipt->operation_id)->effects()->count());
    }

    #[DataProvider('origins')]
    public function test_pending_to_committed_is_stale_not_silent_promotion_or_source_rollback(string $kind): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, $kind);
        $started = $this->cancel($fixture, $source->receipt->operation_id);
        $bound = $this->bind($fixture, $started);
        $this->approve($fixture, $this->bind($fixture, $source))->assertOk();
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $record = $origin->getAttributes();
        $form = $fixture['form']->fresh()->getAttributes();
        $this->approve($fixture, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
        $control = McpOperation::findOrFail($started->receipt->operation_id);
        $this->assertSame('stale', $control->state);
        $this->assertNull($control->committed_at);
        $this->assertNull($control->approval->consumed_at);
        $this->assertFalse($control->executionGrant()->exists());
        $this->assertSame($record, $origin->fresh()->getAttributes());
        $this->assertSame($form, $fixture['form']->fresh()->getAttributes());
    }

    public function test_actual_native_generation_absence_and_recursive_controls_are_refused_before_admission(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture);
        $started = $this->cancel($fixture, $source->receipt->operation_id);
        $counts = $this->counts();
        $this->assertFailure(fn () => $this->cancel($fixture, $started->receipt->operation_id), OperationFailure::NotConfigured);
        $worker = $this->startWorker('admit', [
            'access_token' => $fixture['tokens']['access_token'],
            'target_id' => $source->receipt->operation_id, 'key' => (string) Str::uuid(),
        ], generation: 0);
        $this->assertSame(OperationFailure::NotConfigured->value, $this->workerResult($worker)['error']);
        $this->assertSame($counts, $this->counts());
        $this->assertSame('awaiting_approval', McpOperation::findOrFail($source->receipt->operation_id)->state);
    }

    public function test_real_native_commit_is_terminal_and_never_turns_ordinary_native_callbacks_into_cancellable_effects(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, committed: true);
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $counts = $this->counts();
        $form = $fixture['form']->fresh()->getAttributes();
        $this->assertSame('succeeded', $origin->state);
        $this->assertSame(0, $origin->effects()->count());
        $this->assertFailure(fn () => $this->cancel($fixture, $origin->id), OperationFailure::InvalidState);
        $this->assertSame($counts, $this->counts());
        $this->assertSame($form, $fixture['form']->fresh()->getAttributes());
    }

    public function test_pending_needs_the_actual_original_live_token_while_committed_uses_its_sealed_grant_after_rotation(): void
    {
        $fixture = $this->fixture();
        $pending = $this->source($fixture, 'export');
        $committed = $this->source($fixture, 'export', true);
        $sourceToken = McpOAuth::context($fixture['tokens']['access_token'])->tokenId;
        $current = $this->rotate($fixture);
        $this->assertTrue(McpAccessToken::findOrFail($sourceToken)->revoked);
        $this->assertNull(McpAccessToken::findOrFail($sourceToken)->explicit_revoked_at);
        $this->assertFailure(fn () => $this->cancel($current, $pending->receipt->operation_id), OperationFailure::Revoked);
        $started = $this->cancel($current, $committed->receipt->operation_id);
        $bound = $this->bind($current, $started);
        app(McpRevocationService::class)->accessToken($sourceToken);
        $origin = McpOperation::findOrFail($committed->receipt->operation_id);
        $this->assertNotNull($origin->executionGrant->revoked_at);
        $before = $origin->getAttributes();
        $this->approve($current, $bound)->assertStatus(OperationFailure::Revoked->status())->assertJsonPath('error', OperationFailure::Revoked->value);
        $this->assertSame($before, $origin->fresh()->getAttributes());
        $this->assertNull(McpOperation::findOrFail($started->receipt->operation_id)->approval->consumed_at);
        $this->assertSame('revoked', McpOperation::findOrFail($started->receipt->operation_id)->state);
    }

    public function test_a_missing_committed_grant_never_falls_back_to_a_still_live_source_reference(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, 'export', true);
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $this->assertFalse(McpAccessToken::findOrFail(McpOAuth::context($fixture['tokens']['access_token'])->tokenId)->revoked);
        $origin->executionGrant()->delete();
        $counts = $this->counts();
        $this->assertFailure(fn () => $this->cancel($fixture, $origin->id), OperationFailure::Revoked);
        $this->assertSame($counts, $this->counts());
        $this->assertSame('queued', $origin->fresh()->state);
    }

    public function test_denial_and_expiry_of_the_control_do_not_stop_its_source(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, 'export', true);
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $before = $origin->getAttributes();
        $denied = $this->cancel($fixture, $origin->id);
        $this->approve($fixture, $this->bind($fixture, $denied), 'deny')->assertOk()->assertJsonPath('state', 'denied');
        $this->assertSame($before, $origin->fresh()->getAttributes());
        config(['mcp-operations.approval_seconds' => 60]);
        $expired = $this->cancel($fixture, $origin->id);
        $bound = $this->bind($fixture, $expired);
        $this->travel(61)->seconds();
        try {
            $this->approve($fixture, $bound)->assertStatus(410)->assertJsonPath('error', 'approval_expired');
            $this->assertSame($before, $origin->fresh()->getAttributes());
            $this->assertSame('expired', McpOperation::findOrFail($expired->receipt->operation_id)->state);
        } finally {
            $this->travelBack();
        }
    }

    public function test_leased_work_is_fenced_but_sending_remains_uncertain_after_a_real_crashed_lease(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, 'export', true);
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $effect = $origin->effects()->sole();
        $worker = app(OutboxWorker::class);
        $claim = $worker->claim($effect->id);
        $this->assertNotNull($claim);
        $control = $this->cancel($fixture, $origin->id);
        $this->approve($fixture, $this->bind($fixture, $control))->assertOk();
        $this->assertNull($worker->beginSend($claim));
        $this->assertSame(EffectState::Cancelled, $effect->fresh()->state);
        $this->assertGreaterThan($claim->fence, $effect->fresh()->fence);
        $this->assertSame(1, $this->controlResult($fixture, $control->receipt->operation_id)->newly_cancelled_items);

        $source = $this->source($fixture, 'export', true);
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $effect = $origin->effects()->sole();
        $claim = $worker->claim($effect->id);
        $this->assertNotNull($worker->beginSend($claim));
        $sending = $effect->fresh()->getAttributes();
        $control = $this->cancel($fixture, $origin->id);
        $bound = $this->bind($fixture, $control);
        $this->assertSame(1, $bound->preview->max_unstarted_items);
        $this->approve($fixture, $bound)->assertOk();
        $atCommit = $this->controlResult($fixture, $control->receipt->operation_id);
        $this->assertSame(0, $atCommit->newly_cancelled_items);
        $this->assertSame('running', $atCommit->target_receipt_at_commit->state);
        $this->assertTrue($atCommit->target_receipt_at_commit->cancel_requested);
        $this->assertSame($sending, $effect->fresh()->getAttributes());
        $this->travel(91)->seconds();
        try {
            $worker->recover($effect->id);
            $this->assertSame(EffectState::Uncertain, $effect->fresh()->state);
            $this->assertSame('uncertain', $origin->fresh()->state);
            $this->assertNull($worker->claim($effect->id));
            $this->assertSame(JsonValue::canonical($atCommit), JsonValue::canonical($this->controlResult($fixture, $control->receipt->operation_id)));
        } finally {
            $this->travelBack();
        }
    }

    public function test_genuine_export_completion_before_confirmation_is_a_noop_not_a_rollback_or_marker_write(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, 'export', true);
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $control = $this->cancel($fixture, $origin->id);
        $bound = $this->bind($fixture, $control);
        app(OutboxWorker::class)->run($origin->effects()->sole()->id);
        $this->assertSame('succeeded', $origin->fresh()->state);
        $record = $origin->fresh()->getAttributes();
        $this->approve($fixture, $bound)->assertOk();
        $result = $this->controlResult($fixture, $control->receipt->operation_id);
        $this->assertSame('no_unstarted_work', $result->outcome);
        $this->assertSame(0, $result->newly_cancelled_items);
        $this->assertFalse($result->pending_approval_cancelled);
        $this->assertFalse($result->target_receipt_at_commit->cancel_requested);
        $this->assertSame('succeeded', $result->target_receipt_at_commit->state);
        $this->assertSame($record, $origin->fresh()->getAttributes());
    }

    public function test_source_progress_checks_do_not_change_ordinary_operation_snapshot_semantics(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, 'export', true);
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $ordinary = McpAuthoritySnapshot::record($origin);
        $referenced = McpAuthoritySnapshot::source($origin);
        $this->assertNotNull(app(OutboxWorker::class)->claim($origin->effects()->sole()->id));
        $ordinary->assertCurrent();
        $this->assertSame('running', $origin->fresh()->state);
        $this->expectException(McpAuthorityChanged::class);
        $referenced->assertCurrent();
    }

    public function test_foreign_browser_session_and_oauth_cannot_consume_a_bound_control_decision(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture);
        $control = $this->cancel($fixture, $source->receipt->operation_id);
        $bound = $this->bind($fixture, $control);
        $path = '/mcp/approvals/'.$bound->approval_id.'/decision';
        $body = ['decision' => 'approve', 'decision_token' => $bound->decision_token, 'password' => 'Abcd@1234'];
        $this->browser($fixture['tokens']['access_token'], $path, $body)->assertUnauthorized();
        McpOAuth::resetAuth();
        $otherSession = $this->postJson('/login', ['email' => $fixture['user']->email, 'password' => 'Abcd@1234'])->assertOk()->json('token');
        $this->assertNotSame($fixture['browser'], $otherSession);
        $this->browser($otherSession, $path, $body)->assertStatus(OperationFailure::InvalidApproval->status())
            ->assertJsonPath('error', OperationFailure::InvalidApproval->value);
        McpOAuth::resetAuth();
        $this->call('POST', $path, server: [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
            'HTTP_ORIGIN' => 'https://formy.example.test.evil.test', 'HTTP_AUTHORIZATION' => 'Bearer '.$fixture['browser'],
        ], content: json_encode($body, JSON_THROW_ON_ERROR))->assertStatus(403);
        $this->assertNull(McpOperation::findOrFail($control->receipt->operation_id)->approval->consumed_at);
        $this->assertSame('awaiting_approval', McpOperation::findOrFail($source->receipt->operation_id)->state);
        $this->approve($fixture, $bound)->assertOk();
    }

    public function test_source_stop_approval_grant_and_result_roll_back_together_before_an_explicit_retry(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, 'export', true);
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $control = $this->cancel($fixture, $origin->id);
        $bound = $this->bind($fixture, $control);
        $before = $origin->getAttributes();
        $effect = $origin->effects()->sole()->getAttributes();
        $counts = $this->counts();
        $fail = true;
        McpOperation::saving(static function (McpOperation $record) use ($control, &$fail): void {
            if ($fail && $record->id === $control->receipt->operation_id && $record->isDirty('result_ciphertext')) {
                $fail = false;
                throw new RuntimeException('PRIVATE_CANCELLATION_PERSISTENCE_FAILURE');
            }
        });
        $this->approve($fixture, $bound)->assertStatus(500)->assertDontSee('PRIVATE_CANCELLATION_PERSISTENCE_FAILURE', false);
        $this->assertFalse($fail);
        $this->assertSame($counts, $this->counts());
        $this->assertSame($before, $origin->fresh()->getAttributes());
        $this->assertSame($effect, $origin->effects()->sole()->getAttributes());
        $own = McpOperation::findOrFail($control->receipt->operation_id);
        $this->assertNull($own->committed_at);
        $this->assertNull($own->approval->consumed_at);
        $this->assertFalse($own->executionGrant()->exists());
        $this->approve($fixture, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
        $this->assertSame(1, $this->controlResult($fixture, $own->id)->newly_cancelled_items);
    }

    public function test_source_erasure_denies_content_before_indexed_dependent_cleanup_and_runs_after_old_locks(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture);
        $control = $this->cancel($fixture, $source->receipt->operation_id);
        $this->approve($fixture, $this->bind($fixture, $control))->assertOk();
        $own = McpOperation::findOrFail($control->receipt->operation_id);
        $seen = [];
        Event::listen(McpOperationPayloadPruned::class, function (McpOperationPayloadPruned $event) use ($source, $own, &$seen): void {
            if ($event->operationId === $source->receipt->operation_id) {
                $seen[] = ['level' => DB::transactionLevel(), 'pending_cleanup' => $own->fresh()->payload_pruned_at === null];
                $this->assertFailure(fn () => app(StoredOperation::class)->assertBinding($own->fresh()), OperationFailure::ResultExpired);
            }
            if ($event->operationId === $own->id) {
                $seen[] = ['level' => DB::transactionLevel(), 'dependent_erased' => true];
            }
        });
        app(OperationMaintenance::class)->erase(McpOperation::findOrFail($source->receipt->operation_id));
        $this->assertSame([
            ['level' => 0, 'pending_cleanup' => true], ['level' => 0, 'dependent_erased' => true],
        ], $seen);
        $own->refresh();
        $this->assertNotNull($own->payload_pruned_at);
        foreach (['request_ciphertext', 'proposal_ciphertext', 'credential_ciphertext', 'result_ciphertext'] as $column) {
            $this->assertNull($own->{$column});
        }
        $this->assertNull($own->executionGrant->payload_ciphertext);
        $this->assertSame('privacy_erased', $own->executionGrant->revocation_reason);
        $this->assertSame(0, $own->effects()->count());
    }

    public function test_genuine_native_deadline_and_immutable_subject_retention_are_bound_before_the_control_hash(): void
    {
        $fixture = $this->fixture();
        $fixture['user']->customer()->create([
            'paddle_id' => 'cancellation-native-'.Str::uuid(), 'trial_ends_at' => now()->addMinutes(3),
        ]);
        $source = $this->source($fixture);
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        $deadline = app(StoredOperation::class)->proposal($origin)->entitlementWitness->deadline();
        $this->assertNotNull($deadline);
        $started = $this->cancel($fixture, $origin->id);
        $control = McpOperation::findOrFail($started->receipt->operation_id);
        $this->assertTrue($control->expires_at->lte($deadline));
        $this->assertTrue($control->retain_until->lte($deadline));
        $control->retain_until = $control->retain_until->addSecond();
        $this->assertFailure(fn () => $control->saveQuietly(), OperationFailure::InvalidState);
        $control->refresh();
        $control->subject_operation_id = $control->id;
        $this->assertFailure(fn () => $control->saveQuietly(), OperationFailure::InvalidState);
        $control->refresh();
        DB::table('mcp_operations')->where('id', $control->id)->update(['retain_until' => $control->retain_until->addSecond()]);
        $this->assertFailure(fn () => app(StoredOperation::class)->assertBinding($control->fresh()), OperationFailure::StaleProposal);
    }

    public function test_a_consistently_resealed_missing_native_witness_is_stale_never_replaced_by_refresh(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture);
        $control = $this->cancel($fixture, $source->receipt->operation_id);
        $bound = $this->bind($fixture, $control);
        $own = McpOperation::findOrFail($control->receipt->operation_id);
        $value = app(StoredOperation::class)->proposal($own)->value();
        unset($value->entitlement_witness);
        $this->rewritePendingProposal($own, SemanticProposal::fromValue($value));
        $hash = $own->fresh()->proposal_hash;
        $this->approve($fixture, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
        $this->assertSame($hash, $own->fresh()->proposal_hash);
        $this->assertNull(app(StoredOperation::class)->proposal($own->fresh())->entitlementWitness);
        $this->assertNull($own->fresh()->approval->consumed_at);
        $this->assertSame('awaiting_approval', McpOperation::findOrFail($source->receipt->operation_id)->state);
        $this->assertSame('stale', app(OperationLedger::class)->status(
            McpOAuth::context($fixture['tokens']['access_token']),
            $own->id,
        )->state);
    }

    public function test_explicit_frames_close_on_return_exception_and_observed_savepoint_rollback_without_global_state(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture);
        $control = $this->cancel($fixture, $source->receipt->operation_id);
        $own = McpOperation::findOrFail($control->receipt->operation_id);
        $context = McpOAuth::context($fixture['tokens']['access_token']);
        $escaped = $bound = null;
        $this->phase($context, $own, function (McpCredentialContext $fresh, McpCancellationFrame $frame) use ($own, &$escaped, &$bound): void {
            $escaped = $frame;
            $bound = app(CancellationAdapter::class)->forPhase($frame);
            app(McpGrantAuthorizer::class)->authorize($fresh, 'operations.cancel', get_object_vars(app(StoredOperation::class)->arguments($own)), $frame);
            $this->assertSame($own->subject_operation_id, $frame->target($fresh)->operationId);
            DB::transaction(fn () => $frame->assertActive($fresh));
            $frame->assertActive($fresh);
            $this->assertSame(app(CancellationAdapter::class), $bound->canonical());
            $nested = false;
            $nestedBody = function () use (&$nested): void {
                $nested = true;
            };
            $this->assertFailure(fn () => $this->phase($fresh, $own, $nestedBody), OperationFailure::InvalidState);
            $this->assertFalse($nested);
            DB::beginTransaction();
            $frame->assertActive($fresh);
            DB::rollBack();
            $this->assertFailure(fn () => $frame->assertActive($fresh), OperationFailure::InvalidState);
        });
        $this->assertFailure(fn () => $escaped->assertActive($context), OperationFailure::InvalidState);
        $this->assertFailure(fn () => $bound->prepare($context, app(StoredOperation::class)->arguments($own)), OperationFailure::InvalidState);
        $exceptionFrame = null;
        try {
            $this->phase($context, $own, function ($fresh, $frame) use (&$exceptionFrame): void {
                $exceptionFrame = $frame;
                throw new RuntimeException('Intentional frame unwind');
            });
            $this->fail('The frame body exception was swallowed.');
        } catch (RuntimeException $failure) {
            $this->assertSame('Intentional frame unwind', $failure->getMessage());
        }
        $this->assertFailure(fn () => $exceptionFrame->assertActive($context), OperationFailure::InvalidState);
        $entered = 0;
        $contentHook = function ($fresh, $frame) use ($own, &$entered): void {
            $entered++;
            app(McpGrantAuthorizer::class)->authorize($fresh, 'operations.cancel', get_object_vars(app(StoredOperation::class)->arguments($own)), $frame);
            throw new McpAuthorityChanged('Intentional drift after content entry');
        };
        $this->assertFailure(fn () => $this->phase($context, $own, $contentHook), OperationFailure::StaleProposal);
        $this->assertSame(1, $entered);
        $this->assertSame('awaiting_approval', $own->fresh()->state);
        $this->assertNull($own->fresh()->approval->consumed_at);
    }

    public function test_foreign_authority_changed_payload_and_reduced_live_scope_never_disclose_a_cached_control_result(): void
    {
        $fixture = $this->fixture();
        $other = $this->fixture();
        $source = $this->source($fixture, 'export', true);
        $second = $this->source($fixture, 'export', true);
        $key = (string) Str::uuid();
        $control = $this->cancel($fixture, $source->receipt->operation_id, $key);
        $counts = $this->counts();
        $this->assertFailure(fn () => $this->cancel($other, $source->receipt->operation_id), OperationFailure::NotFound);
        $this->assertFailure(fn () => $this->cancel($fixture, $second->receipt->operation_id, $key), OperationFailure::IdempotencyConflict);
        $this->assertSame($counts, $this->counts());
        $this->approve($fixture, $this->bind($fixture, $control))->assertOk();
        $this->assertSame('cancellation_requested', $this->controlResult($fixture, $control->receipt->operation_id)->outcome);
        $reduced = $this->rotate($fixture, ['operations.read']);
        $this->assertFailure(fn () => $this->cancel($reduced, $source->receipt->operation_id, $key), OperationFailure::NotFound);
        $this->assertFailure(fn () => $this->controlResult($reduced, $control->receipt->operation_id), OperationFailure::NotFound);
        $this->rpc($fixture['tokens']['access_token'], 'tools/list')->assertUnauthorized();
    }

    public function test_a_missed_post_commit_erasure_hint_is_recovered_in_bounded_existing_maintenance_batches(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, 'export');
        $controls = [];
        for ($index = 0; $index < 3; $index++) {
            $controls[] = $this->cancel($fixture, $source->receipt->operation_id)->receipt->operation_id;
        }
        $interrupted = false;
        Event::listen(McpOperationPayloadPruned::class, static function (McpOperationPayloadPruned $event) use ($source, &$interrupted): void {
            if ($event->operationId === $source->receipt->operation_id && ! $interrupted) {
                $interrupted = true;
                throw new RuntimeException('Intentional post-commit interruption');
            }
        });
        try {
            app(OperationMaintenance::class)->erase(McpOperation::findOrFail($source->receipt->operation_id));
            $this->fail('The post-commit interruption did not occur.');
        } catch (RuntimeException $failure) {
            $this->assertSame('Intentional post-commit interruption', $failure->getMessage());
        }
        $this->assertSame(0, DB::transactionLevel());
        $this->assertNotNull(McpOperation::findOrFail($source->receipt->operation_id)->payload_pruned_at);
        $this->assertSame(3, McpOperation::whereKey($controls)->whereNull('payload_pruned_at')->count());
        foreach ($controls as $id) {
            $this->assertFailure(fn () => app(StoredOperation::class)->assertBinding(McpOperation::findOrFail($id)), OperationFailure::ResultExpired);
        }
        $maintenance = app(OperationMaintenance::class);
        $this->assertSame(1, $maintenance->pruneDependents($source->receipt->operation_id, 1));
        $this->assertSame(2, McpOperation::whereKey($controls)->whereNull('payload_pruned_at')->count());
        $this->assertSame(1, $maintenance->run(1)['erased']);
        $this->assertSame(1, McpOperation::whereKey($controls)->whereNull('payload_pruned_at')->count());
        $this->assertSame(1, $maintenance->run(1)['erased']);
        $this->assertSame(0, McpOperation::whereKey($controls)->whereNull('payload_pruned_at')->count());
        $this->assertSame(0, $maintenance->pruneDependents($source->receipt->operation_id));
    }

    public function test_frames_cannot_survive_a_replaced_pdo_transaction_and_ordinary_callbacks_keep_their_one_argument_contract(): void
    {
        $fixture = $this->fixture();
        $source = $this->source($fixture, 'export');
        $control = $this->cancel($fixture, $source->receipt->operation_id);
        $own = McpOperation::findOrFail($control->receipt->operation_id);
        $context = McpOAuth::context($fixture['tokens']['access_token']);
        $escaped = null;
        $replace = function ($fresh, $frame) use (&$escaped): void {
            $escaped = $frame;
            $connection = DB::connection();
            $oldPdo = $connection->getPdo();
            $other = app('db.factory')->make($connection->getConfig(), 'cancellation-pdo-negative');
            try {
                $connection->setPdo($other->getPdo());
                DB::beginTransaction();
                $this->assertSame(1, DB::transactionLevel());
                $this->assertNotSame($oldPdo, $connection->getPdo());
                $frame->assertActive($fresh);
            } finally {
                if (DB::transactionLevel() > 0) {
                    DB::rollBack();
                }
                $oldPdo->rollBack();
                $connection->setPdo($oldPdo);
                $other->disconnect();
            }
        };
        $this->assertFailure(fn () => $this->phase($context, $own, $replace), OperationFailure::InvalidState);
        $this->assertFailure(fn () => $escaped->assertActive($context), OperationFailure::InvalidState);
        $origin = McpOperation::findOrFail($source->receipt->operation_id);
        app(McpAuthorityPhases::class)->run(
            $context,
            $origin->operation_type,
            get_object_vars(app(StoredOperation::class)->arguments($origin)),
            McpAuthorityPhase::Status,
            function (McpCredentialContext $fresh): void {
                $this->assertSame(1, func_num_args());
                $this->assertNotNull($fresh->actor());
            },
            app(StoredOperation::class)->proposal($origin),
            snapshot: McpAuthoritySnapshot::record($origin),
        );
        $this->assertSame('awaiting_approval', $own->fresh()->state);
    }

    private function phase(McpCredentialContext $context, McpOperation $control, Closure $body): mixed
    {
        return app(McpAuthorityPhases::class)->run(
            $context,
            'operations.cancel',
            get_object_vars(app(StoredOperation::class)->arguments($control)),
            McpAuthorityPhase::Approval,
            $body,
            app(StoredOperation::class)->proposal($control),
            snapshot: McpAuthoritySnapshot::record($control),
        );
    }

    /** Negative corruption fixture: preserve all hashes so only the missing native proof is exercised. */
    private function rewritePendingProposal(McpOperation $record, SemanticProposal $proposal): void
    {
        $payloads = app(OperationPayloads::class);
        $limit = app(OperationLimits::class)->get('proposal_bytes');
        $hash = $payloads->digest($proposal->value(), $limit);
        $binding = app(McpExecutionBinding::class)->hash(
            app(StoredOperation::class)->reference($record),
            $record->operation_type,
            $record->operation_version,
            $record->schema_version,
            $record->request_hash,
            $hash,
            $record->expires_at,
            $record->execution_family_revision,
            $record->execution_targets_hash,
            $record->subject_operation_id,
            $record->retain_until,
        );
        DB::table('mcp_operations')->where('id', $record->id)->update([
            'proposal_ciphertext' => $payloads->seal($proposal->value(), $limit), 'proposal_hash' => $hash, 'binding_hash' => $binding,
        ]);
        $record->approval()->update(['proposal_hash' => $hash, 'binding_hash' => $binding]);
    }

    public static function origins(): array
    {
        return ['genuine conditional native URL change' => ['native'], 'completed JSON export' => ['export'], 'completed XLSX export' => ['xlsx']];
    }

    public static function exportKinds(): array
    {
        return [['export'], ['xlsx']];
    }
}
