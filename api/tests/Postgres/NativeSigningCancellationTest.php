<?php

namespace Tests\Postgres;

use App\Exceptions\FormRevisionException;
use App\Exceptions\PlanLimitException;
use App\Exceptions\SubmissionRevisionException;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\Submissions\Files\SubmissionFileConfiguration;
use App\Service\Forms\Submissions\Files\SubmissionFileException;
use App\Service\Forms\Submissions\Files\SubmissionFileFailure;
use App\Service\Forms\Submissions\Files\SubmissionFileLocalStore;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use App\Service\Forms\Submissions\SigningFlowOperations;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\PlanPolicy;
use App\Services\Signing\SigningFlowService;
use Carbon\CarbonImmutable;
use Illuminate\Events\Dispatcher;
use Illuminate\Queue\QueueManager;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Symfony\Component\Process\Process;
use Tests\Helpers\McpOperationsPostgresTestCase;
use Tests\Helpers\NativeSigningCancellation;

final class NativeSigningCancellationTest extends McpOperationsPostgresTestCase
{
    protected function setUp(): void
    {
        // The shared operation fixture replaces native events; this cohort must not.
        if (! getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run the owned native-signing-cancel PostgreSQL selector.');
        }
        $this->app = NativeSigningCancellation::boot();
        NativeSigningCancellation::advanceFixtureConfiguration();
        $this->assertSame(Dispatcher::class, Event::getFacadeRoot()::class);
        $this->assertSame(Event::getFacadeRoot(), DB::connection()->getEventDispatcher());
        $this->assertSame(QueueManager::class, Queue::getFacadeRoot()::class);
        $this->assertSame(\Illuminate\Queue\DatabaseQueue::class, Queue::connection()::class);
        $this->assertSame(0, config('native-entitlements.authority_generation'));
        $this->assertFalse(app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::SubmissionQuota));
        $this->assertFalse(config('mcp.formy.enabled'));
        $this->assertFalse(config('mcp.formy.operations.admission_enabled'));
        $this->assertSame('[]', config('mcp.formy.operations.modules'));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    public function test_native_owner_http_keeps_real_callbacks_and_logs_only_after_complete_root_release(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        ['form' => $form, 'row' => $row] = $fixture;
        $original = $row->getRawOriginal();
        DB::table('form_submission_files')->where('form_submission_id', $row->id)->delete();
        $jobs = DB::table('jobs')->count();
        $inventory = DB::table('submission_file_objects')->count();
        $audit = DB::table('admin_audit_logs')->where('target_id', (string) $row->id)->count();
        $this->assertGreaterThan(0, $audit);
        $probe = NativeSigningCancellation::observe($fixture);

        $response = $this->cancelHttp($fixture);
        $probe->enabled = false;
        $this->assertSame(200, $response['status']);
        $this->assertSame([
            'type' => 'success',
            'status' => FormSubmission::ROUTING_CANCELLED,
            'data' => SubmissionRevision::ownerMetadata($form, $row->fresh()),
        ], $response['body']);
        $this->assertSame($response['body']['data']['etag'], $response['etag']);
        $this->assertSame(2, $row->fresh()->submission_revision);
        $this->assertSame($original['data'], $row->fresh()->getRawOriginal('data'));
        $this->assertSame($original['meta'], $row->fresh()->getRawOriginal('meta'));
        $this->assertSame(5, DB::table('form_submission_files')->where('form_submission_id', $row->id)->count());
        $this->assertCount(3, $probe->models);
        foreach ($probe->models as $event) {
            $this->assertTrue($event['quota'], $event['event']);
            $this->assertGreaterThan(0, $event['transaction']);
            $this->assertFalse($event['released']);
        }
        $this->assertCount(2, $probe->usageReads);
        foreach ($probe->usageReads as $query) {
            $this->assertTrue($query['quota']);
        }
        $this->assertSame(['signing.flow.cancelled', 'signing.flow.cancelled_by_owner'], array_column($probe->logs, 'message'));
        foreach ($probe->logs as $log) {
            $this->assertSame(0, $log['transaction']);
            $this->assertFalse($log['quota']);
            $this->assertTrue($log['released']);
        }
        $this->assertSame([], $probe->effects);
        $this->assertSame($jobs, DB::table('jobs')->count());
        $this->assertSame($inventory, DB::table('submission_file_objects')->count());
        $this->assertSame($audit, DB::table('admin_audit_logs')->where('target_id', (string) $row->id)->count());
        $this->assertNull(app(NativeEntitlementRoots::class)->current());
    }

    public function test_native_entry_refuses_an_existing_transaction_before_mutating_or_logging(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $probe = NativeSigningCancellation::observe($fixture);
        DB::beginTransaction();
        try {
            $this->cancel($fixture);
            $this->fail('Cancellation borrowed an outer transaction.');
        } catch (\App\Service\Forms\Submissions\Files\SubmissionFileException $exception) {
            $this->assertSame(\App\Service\Forms\Submissions\Files\SubmissionFileFailure::IoForbidden, $exception->failure);
        } finally {
            DB::rollBack();
            $probe->enabled = false;
        }
        $this->assertSame(FormSubmission::ROUTING_IN_PROGRESS, $fixture['row']->fresh()->routing_status);
        $this->assertSame([], $probe->models);
        $this->assertSame([], $probe->logs);
    }

    public function test_native_entry_refuses_a_real_ambient_scope_or_file_stripe_lease(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $before = $this->snapshot($fixture);
        config([
            'submission-files.backend' => 'local_posix_single_host_v1',
            'submission-files.host_id' => (string) Str::uuid(),
            'submission-files.root' => storage_path('cancel-stripe-'.$fixture['form']->id),
        ]);
        $this->assertFalse(config('submission-files.enabled'));
        $store = new SubmissionFileLocalStore(SubmissionFileConfiguration::backend());
        $probe = NativeSigningCancellation::observe($fixture);
        try {
            SubmissionFileStripes::run($store, [(string) Str::uuid()], fn () => $this->cancel($fixture));
            $this->fail('Cancellation borrowed an actual file-stripe lease.');
        } catch (SubmissionFileException $exception) {
            $this->assertSame(SubmissionFileFailure::IoForbidden, $exception->failure);
        }
        $set = new EntitlementReadSet(EntitlementProfile::SubmissionQuota, [$fixture['workspace']->id], [$fixture['form']->id => $fixture['workspace']->id]);
        try {
            app(NativeEntitlementRoots::class)->run($set, [$fixture['actor']->id], fn () => $this->cancel($fixture));
            $this->fail('Cancellation borrowed an actual complete quota scope.');
        } catch (SubmissionFileException $exception) {
            $this->assertSame(SubmissionFileFailure::IoForbidden, $exception->failure);
        }
        $probe->enabled = false;
        $this->assertSame($before, $this->snapshot($fixture));
        $this->assertSame([], $probe->models);
        $this->assertSame([], $probe->logs);
        $this->assertSame([], $probe->effects);
        SubmissionFileStripes::assertEntry();
        $this->assertSame(0, DB::transactionLevel());
    }

    public function test_paused_cancellation_preserves_collected_cc_and_historical_participants(): void
    {
        $fixture = NativeSigningCancellation::fixture(['routing_status' => FormSubmission::ROUTING_CHANGES_REQUESTED, 'is_signed' => true]);
        $row = $fixture['row'];
        $original = $row->getRawOriginal();
        $completed = $this->participant($row, [
            'status' => FormSubmissionParticipant::STATUS_COMPLETED,
            'decision' => FormSubmissionParticipant::DECISION_APPROVED,
            'signature' => 'immutable-signature',
            'completed_at' => now(),
        ]);
        $cc = $this->participant($row, ['action' => FormSigningStep::ACTION_CC]);
        $historical = $this->participant($row, ['revision' => 1]);
        $corrections = $this->participant($row, [
            'status' => FormSubmissionParticipant::STATUS_CHANGES_REQUESTED,
            'decision' => FormSubmissionParticipant::DECISION_CHANGES_REQUESTED,
        ]);
        $released = $this->participant($row, ['status' => FormSubmissionParticipant::STATUS_DECLINED]);
        $history = $historical->getRawOriginal();
        $probe = NativeSigningCancellation::observe($fixture);

        $receipt = $this->cancel($fixture);
        $probe->enabled = false;
        $this->assertSame([
            'status' => FormSubmission::ROUTING_CANCELLED,
            'data' => SubmissionRevision::ownerMetadata($fixture['form'], $row->fresh()),
        ], $receipt);
        $this->assertSame(array_keys($original), array_keys($row->fresh()->getRawOriginal()));
        foreach (['data', 'meta', 'status', 'is_signed', 'revision', 'evidence_chain_heads', 'completed_at'] as $key) {
            $this->assertSame($original[$key], $row->fresh()->getRawOriginal($key), $key);
        }
        $this->assertSame($history, $historical->fresh()->getRawOriginal());
        $this->assertSame(FormSubmissionParticipant::STATUS_COMPLETED, $completed->fresh()->status);
        $this->assertSame('immutable-signature', $completed->fresh()->signature);
        $this->assertSame(FormSubmissionParticipant::STATUS_PENDING, $cc->fresh()->status);
        $this->assertNotNull($cc->fresh()->token_expires_at);
        $this->assertSame(FormSubmissionParticipant::STATUS_EXPIRED, $corrections->fresh()->status);
        $this->assertSame(FormSubmissionParticipant::DECISION_CHANGES_REQUESTED, $corrections->fresh()->decision);
        $this->assertSame(FormSubmissionParticipant::STATUS_DECLINED, $released->fresh()->status);
        $this->assertNotNull($released->fresh()->token_expires_at);
        $this->assertSame(0, $row->participants()->where('revision', 2)->whereNotNull('access_token_hash')->count());
        $this->assertSame(1, PlanPolicy::signedSubmissionsUsed($fixture['workspace']->fresh()));
        $this->assertCount(2, $probe->logs);
        $this->assertSame([], $probe->effects);
    }

    public function test_repeated_cancellation_preserves_stale_then_not_running_semantics_without_repeated_callbacks(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $this->cancel($fixture);
        $before = $this->snapshot($fixture);
        $probe = NativeSigningCancellation::observe($fixture);
        $this->assertSame(412, $this->cancelHttp($fixture)['status']);
        $fixture['row']->refresh();
        $this->assertSame(409, $this->cancelHttp($fixture)['status']);
        $probe->enabled = false;
        $this->assertSame($before, $this->snapshot($fixture));
        $this->assertSame([], $probe->models);
        $this->assertSame([], $probe->logs);
        $this->assertSame([], $probe->effects);
    }

    public function test_expired_plan_allows_unchanged_and_decreased_usage_even_while_over_allowance(): void
    {
        foreach ([false, true] as $signed) {
            $fixture = NativeSigningCancellation::fixture(['is_signed' => $signed]);
            $fixture['actor']->customer()->create([
                'paddle_id' => 'cancel-expired-'.$fixture['actor']->id,
                'trial_ends_at' => now()->subDay(),
            ]);
            $pool = Workspace::create(['name' => 'Pooled signed documents']);
            $pool->users()->attach($fixture['actor'], ['role' => 'admin']);
            $pooledForm = Form::factory()->forWorkspace($pool)->createdBy($fixture['actor'])->create(['properties' => []]);
            for ($index = 0; $index < 2; $index++) {
                $pooledForm->submissions()->create(['data' => [], 'status' => 'completed', 'is_signed' => true]);
            }
            $this->assertSame('free', PlanPolicy::tierForWorkspace($fixture['workspace']->fresh()));
            $this->assertSame(1, PlanPolicy::signedSubmissionsAllowance($fixture['workspace']->fresh()));
            $this->assertSame(3, PlanPolicy::signedSubmissionsUsed($fixture['workspace']->fresh()));
            $probe = NativeSigningCancellation::observe($fixture);
            $this->assertSame(200, $this->cancelHttp($fixture)['status']);
            $probe->enabled = false;
            $this->assertCount(2, $probe->usageReads);
            $this->assertSame($signed ? 3 : 2, PlanPolicy::signedSubmissionsUsed($fixture['workspace']->fresh()));
            $this->assertSame(0, $fixture['row']->participants()->consumingQuota()->count());
            $this->assertSame([], $probe->effects);
        }
    }

    public function test_native_http_authorization_and_both_original_preconditions_precede_mutation(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $before = $this->snapshot($fixture);
        $probe = NativeSigningCancellation::observe($fixture);
        $base = [
            'expected_form_revision' => $fixture['form']->definition_revision,
            'expected_submission_revision' => $fixture['row']->submission_revision,
        ];
        foreach ([
            [[], 428],
            [['expected_form_revision' => $base['expected_form_revision']], 428],
            [[...$base, 'expected_form_revision' => 'bad'], 422],
            [[...$base, 'expected_submission_revision' => 'bad'], 422],
            [[...$base, 'expected_form_revision' => $base['expected_form_revision'] + 1], 412],
            [[...$base, 'expected_submission_revision' => $base['expected_submission_revision'] + 1], 412],
        ] as [$body, $status]) {
            $this->assertSame($status, $this->cancelHttp($fixture, $body)['status']);
        }
        $stranger = User::factory()->create();
        $response = $this->cancelHttp([...$fixture, 'actor' => $stranger], ['expected_form_revision' => 'bad']);
        $this->assertSame(403, $response['status']);
        $this->assertArrayNotHasKey('data', $response['body']);
        $this->assertArrayNotHasKey('current_revision', $response['body']);
        $this->assertNull($response['etag']);
        $fixture['workspace']->users()->updateExistingPivot($fixture['actor']->id, ['role' => 'readonly']);
        $response = $this->cancelHttp($fixture, [...$base, 'expected_submission_revision' => 1000]);
        $this->assertSame(403, $response['status']);
        $this->assertArrayNotHasKey('current_revision', $response['body']);
        $probe->enabled = false;
        $this->assertSame($before, $this->snapshot($fixture));
        $this->assertSame([], $probe->models);
        $this->assertSame([], $probe->usageReads);
        $this->assertSame([], $probe->logs);
    }

    public function test_late_real_save_veto_rolls_back_participants_and_the_actual_tracking_callback(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        DB::table('form_submission_files')->where('form_submission_id', $fixture['row']->id)->delete();
        $before = $this->snapshot($fixture);
        $probe = NativeSigningCancellation::observe($fixture);
        $vetoes = 0;
        Event::listen('eloquent.updating: '.FormSubmission::class, function (FormSubmission $row) use ($fixture, &$vetoes): ?bool {
            if ($row->id === $fixture['row']->id) {
                $vetoes++;
                $this->assertNotNull(app(NativeEntitlementRoots::class)->current());
                $this->assertSame(2, DB::table('form_submission_files')->where('form_submission_id', $row->id)->count());

                return false;
            }

            return null;
        });
        try {
            $this->cancel($fixture);
            $this->fail('A veto was acknowledged as cancellation.');
        } catch (RuntimeException $exception) {
            $this->assertSame('Response persistence was cancelled.', $exception->getMessage());
        }
        $probe->enabled = false;
        $this->assertSame(1, $vetoes);
        $this->assertSame($before, $this->snapshot($fixture));
        $this->assertSame([], $probe->logs);
        $this->assertSame([], $probe->effects);
        $this->assertNull(app(NativeEntitlementRoots::class)->current());
        $this->assertSame(0, DB::transactionLevel());
    }

    public function test_native_db_seam_is_atomic_even_when_its_rooted_caller_handles_the_save_veto(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        DB::table('form_submission_files')->where('form_submission_id', $fixture['row']->id)->delete();
        $before = $this->snapshot($fixture);
        Event::listen('eloquent.updating: '.FormSubmission::class, static fn (FormSubmission $row) => $row->id === $fixture['row']->id ? false : null);
        $set = new EntitlementReadSet(EntitlementProfile::SubmissionQuota, [$fixture['workspace']->id], [$fixture['form']->id => $fixture['workspace']->id]);
        app(NativeEntitlementRoots::class)->run($set, [$fixture['actor']->id], function ($scope) use ($fixture): void {
            try {
                SigningFlowService::make()->cancelOwnerUnderQuota($fixture['actor'], $fixture['form'], $fixture['row'], $scope);
                $this->fail('The native mutation acknowledged a veto.');
            } catch (RuntimeException $exception) {
                $this->assertSame('Response persistence was cancelled.', $exception->getMessage());
            }
        });
        $this->assertSame($before, $this->snapshot($fixture));
    }

    public function test_real_commit_failure_never_publishes_a_cancellation_diagnostic_or_receipt(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        if (! Schema::hasTable('native_signing_cancel_commit_guard')) {
            DB::statement('CREATE TABLE native_signing_cancel_commit_guard (actor_id bigint REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED)');
        }
        $before = $this->snapshot($fixture);
        $probe = NativeSigningCancellation::observe($fixture);
        Event::listen('eloquent.updated: '.FormSubmission::class, static function (FormSubmission $row) use ($fixture): void {
            if ($row->id === $fixture['row']->id) {
                DB::table('native_signing_cancel_commit_guard')->insert(['actor_id' => -1]);
            }
        });
        try {
            $this->cancel($fixture);
            $this->fail('A deferred PostgreSQL constraint failure was acknowledged.');
        } catch (\Illuminate\Database\QueryException|\PDOException $exception) {
            $this->assertStringContainsString('23503', $exception->getMessage());
        }
        $probe->enabled = false;
        $this->assertSame($before, $this->snapshot($fixture));
        $this->assertSame([], $probe->logs);
        $this->assertSame(0, DB::table('native_signing_cancel_commit_guard')->count());
        $this->assertNull(app(NativeEntitlementRoots::class)->current());
        $this->assertSame(0, DB::transactionLevel());
    }

    public function test_fresh_after_write_usage_rejects_a_real_callback_increase_and_rolls_back_every_row(): void
    {
        $fixture = NativeSigningCancellation::fixture(['is_signed' => true]);
        $peer = $fixture['form']->submissions()->create(['data' => [], 'status' => 'completed', 'is_signed' => false])->refresh();
        $before = $this->snapshot($fixture);
        $probe = NativeSigningCancellation::observe($fixture);
        Event::listen('eloquent.updated: '.FormSubmission::class, static function (FormSubmission $row) use ($fixture, $peer): void {
            if ($row->id === $fixture['row']->id) {
                $peer->forceFill(['is_signed' => true])->save();
            }
        });
        try {
            $this->cancel($fixture);
            $this->fail('The fresh quota comparison was omitted.');
        } catch (PlanLimitException) {
            $this->addToAssertionCount(1);
        }
        $probe->enabled = false;
        $this->assertSame($before, $this->snapshot($fixture));
        $this->assertFalse($peer->fresh()->is_signed);
        $this->assertSame(1, $peer->fresh()->submission_revision);
        $this->assertCount(2, $probe->usageReads);
        $this->assertSame([], $probe->logs);
        $this->assertSame([], $probe->effects);
    }

    public function test_actual_trial_expiry_and_configuration_drift_discard_the_tentative_cancellation(): void
    {
        foreach (['trial', 'configuration'] as $case) {
            Carbon::setTestNow('2026-06-15 12:00:00');
            CarbonImmutable::setTestNow('2026-06-15 12:00:00');
            $fixture = NativeSigningCancellation::fixture();
            if ($case === 'trial') {
                $fixture['actor']->customer()->create([
                    'paddle_id' => 'cancel-trial-'.$fixture['actor']->id,
                    'trial_ends_at' => now()->addSecond(),
                ]);
            }
            $before = $this->snapshot($fixture);
            $probe = NativeSigningCancellation::observe($fixture);
            Event::listen('eloquent.updated: '.FormSubmission::class, static function (FormSubmission $row) use ($fixture, $case): void {
                if ($row->id !== $fixture['row']->id) {
                    return;
                }
                if ($case === 'trial') {
                    Carbon::setTestNow('2026-06-15 12:00:02');
                    CarbonImmutable::setTestNow('2026-06-15 12:00:02');
                } else {
                    config(['plans.tiers.free.limits.signed_submissions_limit' => 100]);
                }
            });
            try {
                $this->cancel($fixture);
                $this->fail('Cancellation survived a changed native authority basis.');
            } catch (EntitlementException $exception) {
                $this->assertSame($case === 'trial' ? EntitlementFailure::Expired : EntitlementFailure::Unavailable, $exception->failure);
            }
            $probe->enabled = false;
            $this->assertSame($before, $this->snapshot($fixture));
            $this->assertSame([], $probe->logs);
            $this->assertSame([], $probe->effects);
        }
    }

    public function test_native_mutation_seam_rejects_wrong_profile_and_a_released_real_scope(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $before = $this->snapshot($fixture);
        $roots = app(NativeEntitlementRoots::class);
        $set = new EntitlementReadSet(EntitlementProfile::FormDefinition, [$fixture['workspace']->id], [$fixture['form']->id => $fixture['workspace']->id]);
        try {
            $roots->run($set, [$fixture['actor']->id], fn ($scope) => SigningFlowService::make()->cancelOwnerUnderQuota(
                $fixture['actor'],
                $fixture['form'],
                $fixture['row'],
                $scope,
            ));
            $this->fail('The mutation accepted a non-quota scope.');
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::IncompatiblePrefix, $exception->failure);
        }
        $set = new EntitlementReadSet(EntitlementProfile::SubmissionQuota, [$fixture['workspace']->id], [$fixture['form']->id => $fixture['workspace']->id]);
        $closed = $roots->run($set, [$fixture['actor']->id], fn ($scope) => $scope);
        try {
            SigningFlowService::make()->cancelOwnerUnderQuota($fixture['actor'], $fixture['form'], $fixture['row'], $closed);
            $this->fail('The mutation accepted a released scope.');
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::IncompatiblePrefix, $exception->failure);
        }
        $this->assertSame($before, $this->snapshot($fixture));
    }

    public function test_native_mutation_seam_preserves_real_token_restrictions_and_declared_target_ownership(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $foreign = NativeSigningCancellation::fixture();
        $before = $this->snapshot($fixture);
        $roots = app(NativeEntitlementRoots::class);
        $set = new EntitlementReadSet(EntitlementProfile::SubmissionQuota, [$fixture['workspace']->id], [$fixture['form']->id => $fixture['workspace']->id]);
        $token = $fixture['actor']->createToken('Read-only cancellation control', ['forms-read']);
        $fixture['actor']->withAccessToken($token->accessToken);
        try {
            $roots->run($set, [$fixture['actor']->id], fn ($scope) => SigningFlowService::make()->cancelOwnerUnderQuota(
                $fixture['actor'],
                $fixture['form'],
                $fixture['row'],
                $scope,
            ));
            $this->fail('Canonical actor refresh discarded the actual token restriction.');
        } catch (\Illuminate\Auth\Access\AuthorizationException) {
            $this->assertSame($token->accessToken, $fixture['actor']->currentAccessToken());
        }
        try {
            $roots->run($set, [$fixture['actor']->id], fn ($scope) => SigningFlowService::make()->cancelOwnerUnderQuota(
                $fixture['actor'],
                $foreign['form'],
                $foreign['row'],
                $scope,
            ));
            $this->fail('The mutation used an undeclared foreign target.');
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::IncompatiblePrefix, $exception->failure);
        }
        $stranger = User::factory()->create();
        try {
            $roots->run($set, [$stranger->id], fn ($scope) => SigningFlowService::make()->cancelOwnerUnderQuota(
                $stranger,
                $fixture['form'],
                $fixture['row'],
                $scope,
            ));
            $this->fail('A canonical User prefix was mistaken for target authorization.');
        } catch (\Illuminate\Auth\Access\AuthorizationException) {
            $this->addToAssertionCount(1);
        }
        $this->assertSame($before, $this->snapshot($fixture));
    }

    public function test_post_release_logging_failure_cannot_skip_the_second_diagnostic_or_change_committed_http_success(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $probe = NativeSigningCancellation::observe($fixture, ['signing.flow.cancelled']);
        $response = $this->cancelHttp($fixture);
        $probe->enabled = false;
        $this->assertSame(200, $response['status']);
        $this->assertSame(FormSubmission::ROUTING_CANCELLED, $fixture['row']->fresh()->routing_status);
        $this->assertSame(2, $fixture['row']->fresh()->submission_revision);
        $this->assertSame([
            'signing.flow.cancelled', 'Fail-open: signing.cancellation_diagnostics', 'signing.flow.cancelled_by_owner',
        ], array_column($probe->logs, 'message'));
        $reported = $probe->logs[1]['context'];
        $this->assertSame('A committed signing cancellation diagnostic could not be recorded.', $reported['message']);
        $this->assertStringNotContainsString('PRIVATE-LOG-FAILURE', json_encode($probe->logs, JSON_THROW_ON_ERROR));
        $this->assertStringNotContainsString('Private answer', json_encode($probe->logs, JSON_THROW_ON_ERROR));
        foreach ($probe->logs as $log) {
            $this->assertTrue($log['released']);
            $this->assertFalse($log['quota']);
            $this->assertSame(0, $log['transaction']);
        }
    }

    public function test_post_release_history_changed_diagnostics_cannot_be_mapped_to_a_rolled_back_http_conflict(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $failure = new EntitlementException(EntitlementFailure::HistoryChanged);
        $probe = NativeSigningCancellation::observe(
            $fixture,
            ['signing.flow.cancelled', 'signing.flow.cancelled_by_owner'],
            $failure,
        );
        $response = $this->cancelHttp($fixture);
        $probe->enabled = false;
        $row = $fixture['row']->fresh();
        $this->assertSame(200, $response['status']);
        $this->assertSame([
            'type' => 'success',
            'status' => FormSubmission::ROUTING_CANCELLED,
            'data' => SubmissionRevision::ownerMetadata($fixture['form'], $row),
        ], $response['body']);
        $this->assertSame($response['body']['data']['etag'], $response['etag']);
        $this->assertTrue($response['cache_control_no_store']);
        $this->assertSame(FormSubmission::ROUTING_CANCELLED, $row->routing_status);
        $this->assertSame(2, $row->submission_revision);
        $this->assertSame(0, $row->participants()->consumingQuota()->count());
        $this->assertSame(0, $row->participants()->whereNotNull('access_token_hash')->count());
        $this->assertSame([
            'signing.flow.cancelled', 'Fail-open: signing.cancellation_diagnostics',
            'signing.flow.cancelled_by_owner', 'Fail-open: signing.cancellation_diagnostics',
        ], array_column($probe->logs, 'message'));
        foreach ([1, 3] as $index) {
            $this->assertSame('A committed signing cancellation diagnostic could not be recorded.', $probe->logs[$index]['context']['message']);
        }
        $this->assertFalse(str_contains(json_encode($probe->logs, JSON_THROW_ON_ERROR), $failure->getMessage()), 'The diagnostic reporter must not expose the original exception.');
        foreach ($probe->logs as $log) {
            $this->assertSame(0, $log['transaction']);
            $this->assertFalse($log['quota']);
            $this->assertTrue($log['released']);
        }
        $this->assertCount(3, $probe->models);
        $this->assertSame([], $probe->effects);
        $this->assertSame(['transaction' => 0, 'quota' => false, 'released' => true], $probe->boundary());
    }

    public function test_failure_of_both_log_sinks_uses_one_real_sapi_record_without_changing_the_committed_receipt(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $process = $this->diagnosticsWorker($fixture);
        $output = json_decode(trim(explode("\n", trim($process->getOutput()))[1]), true, 32, JSON_THROW_ON_ERROR);
        $this->assertSame(0, $process->getExitCode(), $process->getErrorOutput());
        $this->assertSame([
            'status' => FormSubmission::ROUTING_CANCELLED,
            'data' => SubmissionRevision::ownerMetadata($fixture['form'], $fixture['row']->fresh()),
        ], $output['result']);
        $this->assertSame(
            "Formy: committed signing cancellation diagnostic reporting failed.\n",
            $process->getErrorOutput(),
        );
        $this->assertSame([
            'signing.flow.cancelled', 'Fail-open: signing.cancellation_diagnostics',
            'signing.flow.cancelled_by_owner', 'Fail-open: signing.cancellation_diagnostics',
        ], array_column($output['observed']['logs'], 'message'));
        $this->assertStringNotContainsString('PRIVATE-LOG-FAILURE', $process->getOutput().$process->getErrorOutput());
        foreach ($output['observed']['logs'] as $log) {
            $this->assertTrue($log['released']);
        }
        $this->assertSame(2, $fixture['row']->fresh()->submission_revision);
        $this->assertSame([], $output['observed']['effects']);
    }

    public function test_post_release_history_changed_reporting_failure_preserves_committed_http_success(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $process = $this->diagnosticsWorker($fixture, action: 'cancel_http_diagnostics_fail');
        $this->assertSame(0, $process->getExitCode());
        $lines = explode("\n", trim($process->getOutput()));
        $output = json_decode($lines[array_key_last($lines)], true, 32, JSON_THROW_ON_ERROR);
        $this->assertSame(200, $output['result']['status']);
        $this->assertSame(['data', 'status', 'type'], $output['result']['body_keys']);
        $this->assertSame(0, $output['result']['unknown_body_key_count']);
        $this->assertSame('success', $output['result']['body_type']);
        $this->assertNull($output['result']['body_code']);
        $this->assertTrue($output['result']['etag_present']);
        $this->assertTrue($output['result']['cache_control_no_store']);
        $this->assertSame("Formy: committed signing cancellation diagnostic reporting failed.\n", $process->getErrorOutput());
        $this->assertSame(3, $output['observed']['model_event_count']);
        $this->assertSame(2, $output['observed']['usage_read_count']);
        $this->assertSame(0, $output['observed']['effect_count']);
        $this->assertSame(2, $output['observed']['cancellation_diagnostic_count']);
        $this->assertSame(4, $output['observed']['log_count']);
        foreach ($output['observed']['log_boundaries'] as $boundary) {
            $this->assertSame(['transaction' => 0, 'quota' => false, 'released' => true], $boundary);
        }
        $this->assertSame(['transaction' => 0, 'quota' => false, 'released' => true], $output['observed']['exit']);
        $row = $fixture['row']->fresh();
        $this->assertSame(FormSubmission::ROUTING_CANCELLED, $row->routing_status);
        $this->assertSame(2, $row->submission_revision);
        $this->assertSame(0, $row->participants()->consumingQuota()->count());
        $this->assertSame(0, $row->participants()->whereNotNull('access_token_hash')->count());
    }

    public function test_unavailable_php_emergency_sink_does_not_turn_a_committed_cancellation_into_a_failure(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $process = $this->diagnosticsWorker($fixture, emergencyUnavailable: true);
        $this->assertSame(0, $process->getExitCode(), $process->getErrorOutput());
        $lines = explode("\n", trim($process->getOutput()));
        $output = json_decode($lines[array_key_last($lines)], true, 32, JSON_THROW_ON_ERROR);
        $this->assertSame(FormSubmission::ROUTING_CANCELLED, $output['result']['status']);
        $this->assertSame(2, $fixture['row']->fresh()->submission_revision);
        $this->assertSame('', $process->getErrorOutput());
        $this->assertCount(4, $output['observed']['logs']);
        $this->assertSame(['transaction' => 0, 'quota' => false, 'released' => true], $output['observed']['exit']);
    }

    public function test_a_committed_row_writer_wins_before_cancellation_and_the_original_response_cas_is_not_rebased(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $body = $this->payload($fixture);
        $winner = $this->startWorkers([['row_edit_hold', $body]])[0];
        $this->assertHolding($winner);
        $cancel = $this->startWorkers([['cancel', $body]]);
        $this->assertBlocked($cancel);
        $this->releaseWorker($winner);
        $this->assertSame(2, $this->results([$winner])[0]['result']['submission_revision']);
        $denied = $this->results($cancel)[0];
        $this->assertSame(SubmissionRevisionException::class, $denied['exception']);
        $this->assertSame(412, $denied['status']);
        $this->assertSame([], $denied['observed']['logs']);
        $this->assertSame([], $denied['observed']['models']);
        $this->assertSame(FormSubmission::ROUTING_IN_PROGRESS, $fixture['row']->fresh()->routing_status);
        $this->assertSame('Competing native row writer', $fixture['row']->fresh()->data['answer']);
        $this->assertNotNull($fixture['participant']->fresh()->access_token_hash);
    }

    public function test_a_committed_form_definition_writer_fences_the_original_form_base_before_any_response_change(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $body = $this->payload($fixture);
        $winner = $this->startWorkers([['form_edit_hold', $body]])[0];
        $this->assertHolding($winner);
        $cancel = $this->startWorkers([['cancel', $body]]);
        $this->assertBlocked($cancel);
        $this->releaseWorker($winner);
        $this->assertSame($body['form_revision'] + 1, $this->results([$winner])[0]['result']['form_revision']);
        $denied = $this->results($cancel)[0];
        $this->assertSame(FormRevisionException::class, $denied['exception']);
        $this->assertSame(412, $denied['status']);
        $this->assertSame([], $denied['observed']['models']);
        $this->assertSame([], $denied['observed']['logs']);
        $this->assertSame(1, $fixture['row']->fresh()->submission_revision);
        $this->assertNotNull($fixture['participant']->fresh()->access_token_hash);
    }

    public function test_committed_cancellation_wins_before_a_row_writer_and_old_response_cas_cannot_overwrite_it(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $body = $this->payload($fixture);
        $winner = $this->startWorkers([['cancel_hold', $body]])[0];
        $this->assertHolding($winner);
        $writer = $this->startWorkers([['row_edit', $body]]);
        $this->assertBlocked($writer);
        $this->releaseWorker($winner);
        $committed = $this->results([$winner])[0];
        $denied = $this->results($writer)[0];
        $this->assertSame(2, $committed['result']['data']['submission_revision']);
        $this->assertSame(SubmissionRevisionException::class, $denied['exception']);
        $this->assertSame(412, $denied['status']);
        $this->assertSame('Private answer', $fixture['row']->fresh()->data['answer']);
        $this->assertNull($fixture['participant']->fresh()->access_token_hash);
        foreach ($committed['observed']['logs'] as $log) {
            $this->assertTrue($log['released']);
        }
    }

    public function test_cancellation_releases_the_real_account_pooled_reservation_before_a_distinct_actor_quota_writer(): void
    {
        [$fixture, $peer] = $this->pooledFixtures();
        $this->assertNotSame($fixture['actor']->id, $peer['actor']->id);
        $this->assertNotSame($fixture['workspace']->id, $peer['workspace']->id);
        $winner = $this->startWorkers([['cancel_hold', $this->payload($fixture)]])[0];
        $this->assertHolding($winner);
        $writer = $this->startWorkers([['quota_write', $this->payload($peer)]]);
        $this->assertBlocked($writer);
        $this->releaseWorker($winner);
        $this->assertSame(FormSubmission::ROUTING_CANCELLED, $this->results([$winner])[0]['result']['status']);
        $this->assertSame(2, $this->results($writer)[0]['result']['submission_revision']);
        $this->assertTrue($peer['row']->fresh()->is_signed);
        $this->assertSame(0, $fixture['row']->participants()->consumingQuota()->count());
        $this->assertSame(1, PlanPolicy::signedSubmissionsUsed($fixture['workspace']->fresh()));
    }

    public function test_a_quota_writer_that_precedes_cancellation_cannot_borrow_a_future_reservation_release(): void
    {
        [$fixture, $peer] = $this->pooledFixtures();
        $writer = $this->startWorkers([['quota_write_hold', $this->payload($peer)]])[0];
        $this->assertHolding($writer);
        $cancel = $this->startWorkers([['cancel', $this->payload($fixture)]]);
        $this->assertBlocked($cancel);
        $this->releaseWorker($writer);
        $this->assertSame(PlanLimitException::class, $this->results([$writer])[0]['exception']);
        $this->assertSame(FormSubmission::ROUTING_CANCELLED, $this->results($cancel)[0]['result']['status']);
        $this->assertFalse($peer['row']->fresh()->is_signed);
        $this->assertSame(1, $peer['row']->fresh()->submission_revision);
        $this->assertSame(0, PlanPolicy::signedSubmissionsUsed($fixture['workspace']->fresh()));
    }

    public function test_generation_zero_pivot_drift_fails_closed_at_fact_capture_before_the_domain_callback(): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $before = $this->snapshot($fixture);
        $body = $this->payload($fixture);
        $writer = $this->startWorkers([['role_loss_hold', $body]])[0];
        $this->assertHolding($writer);
        $cancel = $this->startWorkers([['cancel', [...$body, 'row_revision' => 9000]]]);
        $this->assertBlocked($cancel);
        $this->releaseWorker($writer);
        $this->assertTrue($this->results([$writer])[0]['result']['changed']);
        $denied = $this->results($cancel)[0];
        $this->assertSame(EntitlementException::class, $denied['exception']);
        $this->assertSame(EntitlementFailure::HistoryChanged, EntitlementFailure::from($denied['failure']));
        $this->assertSame([], $denied['observed']['models']);
        $this->assertSame([], $denied['observed']['usage_reads']);
        $this->assertSame([], $denied['observed']['effects']);
        $this->assertSame([], $denied['observed']['logs']);
        $this->assertSame(['transaction' => 0, 'quota' => false, 'released' => true], $denied['observed']['exit']);
        $this->assertSame($before, $this->snapshot($fixture));
    }

    public function test_generation_zero_pivot_drift_is_an_actionable_conflict_through_the_native_http_handler(): void
    {
        $this->assertFalse(config('app.debug'));
        $this->assertSame(\App\Exceptions\Handler::class, app(\Illuminate\Contracts\Debug\ExceptionHandler::class)::class);
        $fixture = NativeSigningCancellation::fixture();
        $before = $this->snapshot($fixture);
        $beforeUsage = PlanPolicy::signedSubmissionsUsed($fixture['workspace']->fresh());
        $body = $this->payload($fixture);
        $writer = $this->startWorkers([['role_loss_hold', $body]])[0];
        $this->assertHolding($writer);
        $cancel = $this->startWorkers([['cancel_http', [...$body, 'row_revision' => 9000]]]);
        $this->assertBlocked($cancel);
        $waitingQuery = DB::table('pg_stat_activity')->where('pid', $this->workers[$cancel[0]]['pid'])->value('query');
        $this->assertTrue(str_contains($waitingQuery, '"user_workspace"') && str_contains($waitingQuery, 'for update'), 'The actual HTTP request must wait at the native membership fact lock.');
        $this->releaseWorker($writer);
        $this->assertTrue($this->results([$writer])[0]['result']['changed']);
        $denied = $this->results($cancel)[0];
        $denied['protected_state_unchanged'] = $before === $this->snapshot($fixture);
        $denied['usage_unchanged'] = $beforeUsage === PlanPolicy::signedSubmissionsUsed($fixture['workspace']->fresh());
        $this->assertTrue($denied['protected_state_unchanged'], 'The refused cancellation changed protected state.');
        $this->assertTrue($denied['usage_unchanged'], 'The refused cancellation changed native signed usage.');
        $this->assertTrue($denied['observed']['actor_lock_observed']);
        $this->assertSame(0, $denied['observed']['model_event_count']);
        $this->assertSame(0, $denied['observed']['usage_read_count']);
        $this->assertSame(0, $denied['observed']['effect_count']);
        $this->assertSame(0, $denied['observed']['cancellation_diagnostic_count']);
        $this->assertSame(['transaction' => 0, 'quota' => false, 'released' => true], $denied['observed']['exit']);
        $this->assertSame(409, $denied['result']['status'], json_encode($denied, JSON_THROW_ON_ERROR));
        $this->assertSame(['code', 'message', 'type'], $denied['result']['body_keys']);
        $this->assertSame(0, $denied['result']['unknown_body_key_count']);
        $this->assertSame('signing_cancellation_conflict', $denied['result']['body_code']);
        $this->assertSame('error', $denied['result']['body_type']);
        $this->assertTrue($denied['result']['message_matches_conflict']);
        $this->assertFalse($denied['result']['etag_present']);
        $this->assertTrue($denied['result']['cache_control_no_store']);
        $this->assertSame(0, $denied['observed']['log_count']);
        foreach (['en', 'he'] as $locale) {
            $message = trans('messages.signing.cancellation_conflict', [], $locale);
            $this->assertIsString($message);
            $this->assertNotSame('messages.signing.cancellation_conflict', $message);
            $this->assertNotSame('', $message);
        }
    }

    #[DataProvider('otherEntitlementFailures')]
    public function test_http_adapter_preserves_other_injected_entitlement_failures_for_the_default_handler(EntitlementFailure $failure): void
    {
        $fixture = NativeSigningCancellation::fixture();
        $before = $this->snapshot($fixture);
        $probe = NativeSigningCancellation::observe($fixture);
        $injected = new EntitlementException($failure);
        $injections = 0;
        Event::listen('eloquent.retrieved: '.FormSubmission::class, function (FormSubmission $row) use ($fixture, $injected, &$injections): void {
            $scope = app(NativeEntitlementRoots::class)->current();
            if ($row->id !== $fixture['row']->id || $scope === null) {
                return;
            }
            $scope->assertReadSet(new EntitlementReadSet(
                EntitlementProfile::SubmissionQuota,
                [$fixture['workspace']->id],
                [$fixture['form']->id => $fixture['workspace']->id],
            ));
            $scope->assertQuotaWorkspaces($fixture['workspace']->id, []);
            $injections++;
            throw $injected;
        });

        $result = NativeSigningCancellation::closedHttpResult(NativeSigningCancellation::cancelHttp($fixture));
        $probe->enabled = false;
        $this->assertSame(1, $injections);
        $this->assertSame(500, $result['status']);
        $this->assertSame(['message'], $result['body_keys']);
        $this->assertSame(0, $result['unknown_body_key_count']);
        $this->assertNull($result['body_code']);
        $this->assertNull($result['body_type']);
        $this->assertFalse($result['etag_present']);
        $this->assertCount(1, $probe->logs);
        $this->assertTrue(($probe->logs[0]['context']['exception'] ?? null) === $injected, 'The default handler must receive the original exception.');
        $this->assertSame(0, $probe->logs[0]['transaction']);
        $this->assertFalse($probe->logs[0]['quota']);
        $this->assertTrue($probe->logs[0]['released']);
        $this->assertTrue($before === $this->snapshot($fixture), 'The injected refusal changed protected state.');
        $this->assertSame([], $probe->models);
        $this->assertSame([], $probe->usageReads);
        $this->assertSame([], $probe->effects);
        $this->assertSame(['transaction' => 0, 'quota' => false, 'released' => true], $probe->boundary());
    }

    public static function otherEntitlementFailures(): array
    {
        $failures = [];
        foreach (EntitlementFailure::cases() as $failure) {
            if ($failure !== EntitlementFailure::HistoryChanged) {
                $failures[$failure->name] = [$failure];
            }
        }

        return $failures;
    }

    protected function workerScript(): string
    {
        return 'tests/Postgres/native-signing-cancel-worker.php';
    }

    private function payload(array $fixture): array
    {
        return [
            'actor_id' => $fixture['actor']->id, 'form_id' => $fixture['form']->id, 'row_id' => $fixture['row']->id,
            'form_revision' => $fixture['form']->definition_revision, 'row_revision' => $fixture['row']->submission_revision,
        ];
    }

    private function pooledFixtures(): array
    {
        $fixture = NativeSigningCancellation::fixture();
        $owner = $fixture['actor'];
        $fixture['actor'] = User::factory()->create();
        $fixture['workspace']->users()->attach($fixture['actor'], ['role' => 'user']);
        $workspace = Workspace::create(['name' => 'Independent pooled quota writer']);
        $workspace->users()->attach($owner, ['role' => 'admin']);
        $form = Form::factory()->forWorkspace($workspace)->createdBy($owner)->create(['properties' => []]);
        $row = $form->submissions()->create(['data' => [], 'status' => 'completed', 'is_signed' => false])->refresh();

        return [$fixture, ['actor' => $owner, 'workspace' => $workspace, 'form' => $form, 'row' => $row]];
    }

    private function diagnosticsWorker(array $fixture, bool $emergencyUnavailable = false, string $action = 'cancel_diagnostics_fail'): Process
    {
        $command = [PHP_BINARY, '-d', 'memory_limit=-1'];
        if ($emergencyUnavailable) {
            $command = [...$command, '-d', 'disable_functions=error_log'];
        }
        $process = new Process([...$command, $this->workerScript()], base_path(), timeout: 30);
        $process->setInput(json_encode([
            'action' => $action, 'payload' => $this->payload($fixture),
        ], JSON_THROW_ON_ERROR)."\nGO\n");
        $process->run();

        return $process;
    }

    private function participant(FormSubmission $row, array $attributes = []): FormSubmissionParticipant
    {
        return $row->participants()->create(array_replace([
            'revision' => $row->revision, 'routing_order' => 2,
            'action' => FormSigningStep::ACTION_SIGN,
            'status' => FormSubmissionParticipant::STATUS_PENDING,
            'email' => 'participant@example.test',
            'access_token_hash' => hash('sha256', random_bytes(16)),
            'token_expires_at' => now()->addDay(),
        ], $attributes))->refresh();
    }

    private function snapshot(array $fixture): array
    {
        return [
            'form' => $fixture['form']->fresh()->getRawOriginal(),
            'row' => $fixture['row']->fresh()->getRawOriginal(),
            'participants' => DB::table('form_submission_participants')->where('form_submission_id', $fixture['row']->id)
                ->orderBy('id')->get()->map(static fn ($row) => (array) $row)->all(),
            'files' => DB::table('form_submission_files')->where('form_submission_id', $fixture['row']->id)
                ->orderBy('id')->get()->map(static fn ($row) => (array) $row)->all(),
        ];
    }

    private function cancel(array $fixture): array
    {
        return app(SigningFlowOperations::class)->cancel(
            $fixture['actor'],
            $fixture['form'],
            $fixture['row']->id,
            $fixture['form']->definition_revision,
            $fixture['row']->submission_revision,
        );
    }

    private function cancelHttp(array $fixture, ?array $body = null): array
    {
        $response = NativeSigningCancellation::cancelHttp($fixture, $body);

        return [
            'status' => $response->getStatusCode(),
            'body' => json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR),
            'etag' => $response->headers->get('ETag'),
            'cache_control_no_store' => $response->headers->hasCacheControlDirective('no-store'),
        ];
    }
}
