<?php

namespace Tests\Postgres;

use App\Exceptions\PlanLimitException;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Forms\SigningReminderPublication;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\Submissions\Files\SubmissionFileException;
use App\Service\Forms\Submissions\Files\SubmissionFileFailure;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\PlanPolicy;
use App\Services\Messaging\WorkspaceInviteCap;
use App\Services\Signing\SigningNotifier;
use Carbon\CarbonImmutable;
use Illuminate\Events\Dispatcher;
use Illuminate\Queue\DatabaseQueue;
use Illuminate\Queue\QueueManager;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\Helpers\McpOperationsPostgresTestCase;
use Tests\Helpers\NativeSigningCancellation;
use Tests\Helpers\NativeSigningReminder;
use Tests\Helpers\NativeSigningReminderProbe;

final class NativeSigningReminderPreparationTest extends McpOperationsPostgresTestCase
{
    protected function setUp(): void
    {
        if (!getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run the owned native-signing-remind PostgreSQL selector.');
        }
        $this->app = NativeSigningReminder::boot([
            'queue.connections.database.queue' => 'native-remind-'.bin2hex(random_bytes(8)),
        ]);
        NativeSigningCancellation::advanceFixtureConfiguration();
        $this->assertSame(Dispatcher::class, Event::getFacadeRoot()::class);
        $this->assertSame(Event::getFacadeRoot(), DB::connection()->getEventDispatcher());
        $this->assertSame(QueueManager::class, Queue::getFacadeRoot()::class);
        $this->assertSame(DatabaseQueue::class, Queue::connection()::class);
        $this->assertFalse(app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::SubmissionQuota));
        $this->assertSame(0, config('native-entitlements.authority_generation'));
        $this->assertFalse(config('mcp.formy.enabled'));
        $this->assertFalse(config('mcp.formy.operations.admission_enabled'));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    public function test_real_native_owner_http_commits_encrypted_handoffs_not_provider_delivery(): void
    {
        $fixture = NativeSigningReminder::fixture();
        $before = $fixture['row']->getRawOriginal();
        $oldHash = $fixture['participant']->access_token_hash;
        $jobs = DB::table('jobs')->count();
        $inventory = DB::table('submission_file_objects')->count();
        $probe = new NativeSigningReminderProbe($fixture);
        $response = NativeSigningReminder::http($fixture);
        $probe->enabled = false;
        $this->assertSame(200, $response->getStatusCode());
        $body = json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR);
        $this->assertSame([
            'type' => 'success', 'reminded' => 1,
            'data' => SubmissionRevision::ownerMetadata($fixture['form'], $fixture['row']->fresh()),
        ], $body);
        $this->assertSame($body['data']['etag'], $response->headers->get('ETag'));
        $this->assertTrue($response->headers->hasCacheControlDirective('no-store'));
        $this->assertSame($before, $fixture['row']->fresh()->getRawOriginal());
        $participant = $fixture['participant']->fresh();
        $this->assertNotSame($oldHash, $participant->access_token_hash);
        $this->assertSame(3, $participant->reminder_count);
        $this->assertSame(FormSubmissionParticipant::STATUS_NOTIFIED, $participant->status);
        $publications = NativeSigningReminder::publications($fixture);
        $this->assertCount(1, $publications);
        $publication = $publications->sole();
        $this->assertSame(SigningReminderPublication::PENDING, $publication->state);
        $this->assertNull($publication->attempt_started_at);
        $this->assertNull($publication->email_message_id);
        $this->assertNull($publication->credit_receipt);
        $link = $publication->envelope['signing_url'];
        $this->assertFalse(str_contains($publication->getRawOriginal('envelope'), $link));
        $this->assertFalse(str_contains(json_encode($publication, JSON_THROW_ON_ERROR), $link));
        $payload = DB::table('jobs')->where('queue', config('queue.connections.database.queue'))->latest('id')->value('payload');
        $this->assertTrue(str_contains($payload, $publication->uuid));
        $this->assertFalse(str_contains($payload, $link));
        $this->assertSame($jobs + 1, DB::table('jobs')->count());
        $this->assertSame($inventory, DB::table('submission_file_objects')->count());
        $this->assertSame([], NativeSigningReminder::$mailCalls);
        $this->assertCount(3, $probe->models);
        foreach ($probe->models as $event) {
            $this->assertTrue($event['quota']);
            $this->assertGreaterThan(0, $event['transaction']);
        }
        $this->assertCount(2, $probe->usageReads);
        foreach ($probe->usageReads as $read) {
            $this->assertTrue($read['quota']);
        }
        $this->assertSame(['signing.participant.invited', 'signing.flow.reminded'], array_column($probe->logs, 'message'));
        $this->assertReleased($probe);
        $this->assertSame([\Illuminate\Queue\Events\JobQueueing::class], array_column($probe->effects, 'event'));
    }

    public function test_reviving_expired_participant_reuses_actual_response_file_and_audit_callbacks(): void
    {
        $fixture = NativeSigningReminder::fixture(participant: ['status' => FormSubmissionParticipant::STATUS_EXPIRED]);
        $row = $fixture['row'];
        DB::table('form_submission_files')->where('form_submission_id', $row->id)->delete();
        $audit = DB::table('admin_audit_logs')->where('target_id', (string) $row->id)->count();
        $this->assertGreaterThan(0, $audit);
        $original = $row->getRawOriginal();
        $probe = new NativeSigningReminderProbe($fixture);
        NativeSigningReminder::remind($fixture);
        $probe->enabled = false;
        $this->assertSame($original['submission_revision'] + 1, $row->fresh()->submission_revision);
        foreach (['data', 'meta', 'status', 'is_signed', 'revision', 'routing_status'] as $key) {
            $this->assertSame($original[$key], $row->fresh()->getRawOriginal($key));
        }
        $this->assertSame(5, DB::table('form_submission_files')->where('form_submission_id', $row->id)->count());
        $this->assertSame($audit, DB::table('admin_audit_logs')->where('target_id', (string) $row->id)->count());
        $this->assertContains(\App\Events\Models\FormSubmissionUpdating::class, array_column($probe->models, 'event'));
        $this->assertContains(\App\Events\Models\FormSubmissionSaved::class, array_column($probe->models, 'event'));
        foreach ($probe->models as $event) {
            $this->assertTrue($event['quota']);
        }
        $this->assertReleased($probe);
    }

    public function test_due_selection_preserves_cc_decisions_history_future_steps_and_manual_count(): void
    {
        $fixture = NativeSigningReminder::fixture();
        $ack = NativeSigningReminder::participant($fixture, ['action' => FormSigningStep::ACTION_ACKNOWLEDGE, 'reminder_count' => 7]);
        $ignored = [
            NativeSigningReminder::participant($fixture, ['action' => FormSigningStep::ACTION_CC]),
            NativeSigningReminder::participant($fixture, ['routing_order' => 2]),
            NativeSigningReminder::participant($fixture, ['revision' => 1]),
            NativeSigningReminder::participant($fixture, ['status' => FormSubmissionParticipant::STATUS_SUPERSEDED]),
            NativeSigningReminder::participant($fixture, ['decision' => FormSubmissionParticipant::DECISION_APPROVED, 'status' => FormSubmissionParticipant::STATUS_COMPLETED]),
        ];
        $snapshots = array_map(static fn ($participant) => $participant->getRawOriginal(), $ignored);
        $this->assertSame(2, NativeSigningReminder::remind($fixture)['reminded']);
        $this->assertCount(2, NativeSigningReminder::publications($fixture));
        $this->assertSame(7, $ack->fresh()->reminder_count);
        foreach ($ignored as $index => $participant) {
            $this->assertSame($snapshots[$index], $participant->fresh()->getRawOriginal());
        }
    }

    public function test_cooldown_blocks_only_an_all_recent_group_and_zero_allows_distinct_requests(): void
    {
        $fixture = NativeSigningReminder::fixture();
        $peer = NativeSigningReminder::participant($fixture);
        NativeSigningReminder::remind($fixture);
        $before = NativeSigningReminder::snapshot($fixture);
        $this->assertSame(429, NativeSigningReminder::http($fixture)->getStatusCode());
        $this->assertSame($before, NativeSigningReminder::snapshot($fixture));
        $peer->forceFill(['last_reminded_at' => now()->subHour()])->save();
        $this->assertSame(2, NativeSigningReminder::remind($fixture)['reminded']);
        config(['signing.abuse.remind_cooldown_minutes' => 0]);
        NativeSigningCancellation::advanceFixtureConfiguration();
        $this->assertSame(2, NativeSigningReminder::remind($fixture)['reminded']);
        $this->assertCount(6, NativeSigningReminder::publications($fixture));
    }

    public function test_shared_cap_prefix_keeps_the_existing_all_due_reset_and_uninvited_suffix(): void
    {
        config(['signing.abuse.max_invitations_per_workspace_per_hour' => 1]);
        NativeSigningCancellation::advanceFixtureConfiguration();
        $fixture = NativeSigningReminder::fixture();
        $peer = NativeSigningReminder::participant($fixture);
        $expiry = $peer->token_expires_at->getTimestamp();
        $this->assertSame(1, WorkspaceInviteCap::make()->remaining($fixture['workspace']->id));
        $this->assertSame(1, NativeSigningReminder::remind($fixture)['reminded']);
        $this->assertSame(0, WorkspaceInviteCap::make()->remaining($fixture['workspace']->id));
        $this->assertSame(FormSubmissionParticipant::STATUS_PENDING, $peer->fresh()->status);
        $this->assertNull($peer->fresh()->access_token_hash);
        $this->assertNotNull($peer->fresh()->last_reminded_at);
        $this->assertSame($expiry, $peer->fresh()->token_expires_at->getTimestamp());
        $this->assertSame($fixture['participant']->id, NativeSigningReminder::publications($fixture)->sole()->participant_id);
    }

    public function test_zero_cap_claim_has_no_business_mutation_and_no_hidden_fallback(): void
    {
        config(['signing.abuse.max_invitations_per_workspace_per_hour' => 1]);
        NativeSigningCancellation::advanceFixtureConfiguration();
        $fixture = NativeSigningReminder::fixture();
        $this->assertTrue(WorkspaceInviteCap::make()->attempt($fixture['workspace']->id));
        $before = NativeSigningReminder::snapshot($fixture);
        $this->assertSame(409, NativeSigningReminder::http($fixture)->getStatusCode());
        $this->assertSame($before, NativeSigningReminder::snapshot($fixture));
        $this->assertSame([], NativeSigningReminder::$mailCalls);
    }

    #[DataProvider('unavailableMailers')]
    public function test_known_unavailable_email_refuses_the_whole_batch_before_cap_or_token_rotation(string $driver): void
    {
        config([
            'mail.default' => 'unavailable-reminder',
            'mail.mailers.unavailable-reminder' => ['transport' => $driver, 'mailers' => ['native-reminder', 'log']],
        ]);
        NativeSigningCancellation::advanceFixtureConfiguration();
        $fixture = NativeSigningReminder::fixture();
        $before = NativeSigningReminder::snapshot($fixture);
        $remaining = WorkspaceInviteCap::make()->remaining($fixture['workspace']->id);
        $this->assertSame(409, NativeSigningReminder::http($fixture)->getStatusCode());
        $this->assertSame($before, NativeSigningReminder::snapshot($fixture));
        $this->assertSame($remaining, WorkspaceInviteCap::make()->remaining($fixture['workspace']->id));
        $this->assertSame([], NativeSigningReminder::$mailCalls);
    }

    public static function unavailableMailers(): array
    {
        return [['log'], ['array'], ['failover'], ['roundrobin'], ['custom-unqualified']];
    }

    public function test_an_unusable_recipient_refuses_the_entire_mixed_batch_before_any_shared_cap_slot(): void
    {
        config(['mail.default' => 'log']);
        NativeSigningCancellation::advanceFixtureConfiguration();
        $fixture = NativeSigningReminder::fixture(participant: [
            'delivery_channel' => FormSigningStep::CHANNEL_SMS, 'phone' => '+972506793057',
        ]);
        NativeSigningReminder::participant($fixture, ['delivery_channel' => FormSigningStep::CHANNEL_EMAIL]);
        $before = NativeSigningReminder::snapshot($fixture);
        $remaining = WorkspaceInviteCap::make()->remaining($fixture['workspace']->id);
        Http::fake();
        $this->assertSame(409, NativeSigningReminder::http($fixture)->getStatusCode());
        $this->assertSame($before, NativeSigningReminder::snapshot($fixture));
        $this->assertSame($remaining, WorkspaceInviteCap::make()->remaining($fixture['workspace']->id));
        Http::assertNothingSent();
    }

    public function test_real_email_eligibility_does_not_resolve_an_unrelated_unknown_phone_provider(): void
    {
        config(['messaging.channels.whatsapp.driver' => 'unqualified-unrelated-driver']);
        NativeSigningCancellation::advanceFixtureConfiguration();
        $fixture = NativeSigningReminder::fixture();
        Http::fake();
        $this->assertSame(1, NativeSigningReminder::remind($fixture)['reminded']);
        $this->assertCount(1, NativeSigningReminder::publications($fixture));
        Http::assertNothingSent();
    }

    #[DataProvider('inactiveFlows')]
    public function test_non_running_native_flows_preserve_the_existing_preparation_refusal(string $status): void
    {
        $fixture = NativeSigningReminder::fixture(row: ['routing_status' => $status]);
        $before = NativeSigningReminder::snapshot($fixture);
        $remaining = WorkspaceInviteCap::make()->remaining($fixture['workspace']->id);
        $this->assertSame(409, NativeSigningReminder::http($fixture)->getStatusCode());
        $this->assertSame($before, NativeSigningReminder::snapshot($fixture));
        $this->assertSame($remaining, WorkspaceInviteCap::make()->remaining($fixture['workspace']->id));
    }

    public static function inactiveFlows(): array
    {
        return [
            [FormSubmission::ROUTING_CHANGES_REQUESTED],
            [FormSubmission::ROUTING_CANCELLED],
            [FormSubmission::ROUTING_COMPLETED],
        ];
    }

    public function test_native_authority_and_original_form_and_response_cas_precede_disclosure(): void
    {
        $fixture = NativeSigningReminder::fixture();
        $before = NativeSigningReminder::snapshot($fixture);
        $stranger = $fixture;
        $stranger['actor'] = User::factory()->create();
        $denied = NativeSigningReminder::closedHttp(NativeSigningReminder::http($stranger));
        $this->assertSame(403, $denied['status']);
        $this->assertFalse($denied['etag']);
        foreach ([
            ['expected_form_revision' => 9000, 'expected_submission_revision' => $fixture['row']->submission_revision],
            ['expected_form_revision' => $fixture['form']->definition_revision, 'expected_submission_revision' => 9000],
        ] as $body) {
            $this->assertSame(412, NativeSigningReminder::http($fixture, $body)->getStatusCode());
        }
        $this->assertSame(428, NativeSigningReminder::http($fixture, [])->getStatusCode());
        $this->assertSame($before, NativeSigningReminder::snapshot($fixture));
        $fixture['workspace']->users()->updateExistingPivot($fixture['actor']->id, ['role' => 'readonly']);
        $this->assertSame(403, NativeSigningReminder::http($fixture)->getStatusCode());
        $this->assertSame($before, NativeSigningReminder::snapshot($fixture));
    }

    public function test_preparation_captures_the_canonical_locked_actor_revision_not_a_stale_model_attribute(): void
    {
        $fixture = NativeSigningReminder::fixture();
        $original = $fixture['actor']->security_revision;
        $current = $fixture['actor']->fresh();
        $current->forceFill(['password' => \Illuminate\Support\Facades\Hash::make('NewNativeFixturePassword123!')])->save();
        $this->assertGreaterThan($original, $current->fresh()->security_revision);
        $this->assertSame($original, $fixture['actor']->security_revision);
        $this->assertSame(1, NativeSigningReminder::remind($fixture)['reminded']);
        $this->assertSame(
            $current->fresh()->security_revision,
            NativeSigningReminder::publications($fixture)->sole()->actor_security_revision,
        );
    }

    public function test_an_ambient_transaction_cannot_be_borrowed_as_a_native_reminder_root(): void
    {
        $fixture = NativeSigningReminder::fixture();
        $before = NativeSigningReminder::snapshot($fixture);
        DB::beginTransaction();
        try {
            NativeSigningReminder::remind($fixture);
            $this->fail('Native reminder accepted an ambient transaction.');
        } catch (SubmissionFileException $exception) {
            $this->assertSame(SubmissionFileFailure::IoForbidden, $exception->failure);
        } finally {
            DB::rollBack();
        }
        $this->assertSame($before, NativeSigningReminder::snapshot($fixture));
    }

    public function test_the_native_notifier_cannot_reuse_a_genuine_scope_after_its_root_released(): void
    {
        $fixture = NativeSigningReminder::fixture();
        $scope = app(NativeEntitlementRoots::class)->run(
            new EntitlementReadSet(EntitlementProfile::SubmissionQuota, [$fixture['workspace']->id], [
                $fixture['form']->id => $fixture['workspace']->id,
            ]),
            [$fixture['actor']->id],
            static fn ($active) => $active,
        );
        $before = NativeSigningReminder::snapshot($fixture);
        try {
            SigningNotifier::make()->prepareReminderUnderQuota(
                $fixture['actor'],
                $fixture['form'],
                $fixture['row'],
                $scope,
                [$fixture['participant']->id],
            );
            $this->fail('A released real root was accepted as current notifier authority.');
        } catch (\App\Service\Plans\EntitlementException) {
            $this->assertSame($before, NativeSigningReminder::snapshot($fixture));
        }
        $this->assertSame([], NativeSigningReminder::$mailCalls);
    }

    #[DataProvider('vetoStages')]
    public function test_real_model_veto_rolls_back_every_prepared_row_without_publishing(string $stage): void
    {
        $fixture = NativeSigningReminder::fixture(participant: ['status' => FormSubmissionParticipant::STATUS_EXPIRED]);
        $before = NativeSigningReminder::snapshot($fixture);
        $remaining = WorkspaceInviteCap::make()->remaining($fixture['workspace']->id);
        $probe = new NativeSigningReminderProbe($fixture);
        Event::listen('eloquent.saving: '.FormSubmissionParticipant::class, static function ($participant) use ($fixture, $stage): ?bool {
            if ($participant->id !== $fixture['participant']->id) {
                return null;
            }
            return match ($stage) {
                'reset' => $participant->status === FormSubmissionParticipant::STATUS_PENDING && $participant->access_token_hash === null ? false : null,
                'token' => $participant->status === FormSubmissionParticipant::STATUS_PENDING && $participant->access_token_hash !== null ? false : null,
                'invitation' => $participant->status === FormSubmissionParticipant::STATUS_NOTIFIED ? false : null,
                default => null,
            };
        });
        Event::listen('eloquent.updating: '.FormSubmission::class, static fn ($row) => $stage === 'response' && $row->id === $fixture['row']->id ? false : null);
        Event::listen('eloquent.creating: '.SigningReminderPublication::class, static fn () => $stage === 'publication' ? false : null);
        try {
            NativeSigningReminder::remind($fixture);
            $this->fail('A real reminder save veto was acknowledged.');
        } catch (RuntimeException $exception) {
            $this->assertTrue(str_contains($exception->getMessage(), 'cancelled'));
        }
        $probe->enabled = false;
        $this->assertSame($before, NativeSigningReminder::snapshot($fixture));
        $this->assertSame($remaining - 1, WorkspaceInviteCap::make()->remaining($fixture['workspace']->id));
        $this->assertSame([], $probe->effects);
        $this->assertSame([], $probe->logs);
        $this->assertSame([], NativeSigningReminder::$mailCalls);
        SubmissionFileStripes::assertEntry();
    }

    public static function vetoStages(): array
    {
        return [['reset'], ['token'], ['invitation'], ['response'], ['publication']];
    }

    public function test_actual_deferred_postgres_commit_failure_discards_tokens_handoffs_and_callbacks(): void
    {
        if (!Schema::hasTable('native_signing_remind_commit_guard')) {
            DB::statement('CREATE TABLE native_signing_remind_commit_guard (actor_id bigint REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED)');
        }
        $fixture = NativeSigningReminder::fixture();
        $before = NativeSigningReminder::snapshot($fixture);
        $probe = new NativeSigningReminderProbe($fixture);
        Event::listen('eloquent.created: '.SigningReminderPublication::class, static function (): void {
            DB::table('native_signing_remind_commit_guard')->insert(['actor_id' => -1]);
        });
        try {
            NativeSigningReminder::remind($fixture);
            $this->fail('An uncommitted reminder was acknowledged.');
        } catch (\Illuminate\Database\QueryException|\PDOException $exception) {
            $this->assertSame('23503', (string) $exception->getCode());
        }
        $probe->enabled = false;
        $this->assertSame($before, NativeSigningReminder::snapshot($fixture));
        $this->assertSame([], $probe->effects);
        $this->assertSame([], $probe->logs);
        $this->assertSame(0, DB::table('native_signing_remind_commit_guard')->count());
        SubmissionFileStripes::assertEntry();
    }

    public function test_expired_plan_allows_unchanged_over_allowance_but_rejects_fresh_revival_increase(): void
    {
        foreach ([FormSubmissionParticipant::STATUS_NOTIFIED, FormSubmissionParticipant::STATUS_BOUNCED, FormSubmissionParticipant::STATUS_EXPIRED] as $status) {
            $fixture = NativeSigningReminder::fixture(participant: ['status' => $status]);
            $fixture['actor']->customer()->create(['paddle_id' => 'reminder-expired-'.$fixture['actor']->id, 'trial_ends_at' => now()->subDay()]);
            for ($index = 0; $index < 2; $index++) {
                $fixture['form']->submissions()->create(['data' => [], 'status' => 'completed', 'is_signed' => true]);
            }
            $before = NativeSigningReminder::snapshot($fixture);
            if ($status !== FormSubmissionParticipant::STATUS_EXPIRED) {
                $this->assertSame(3, PlanPolicy::signedSubmissionsUsed($fixture['workspace']->fresh()));
                $this->assertSame(1, NativeSigningReminder::remind($fixture)['reminded']);
                $this->assertSame(3, PlanPolicy::signedSubmissionsUsed($fixture['workspace']->fresh()));
            } else {
                try {
                    NativeSigningReminder::remind($fixture);
                    $this->fail('Reminder revival borrowed an unavailable signed allowance.');
                } catch (PlanLimitException) {
                    $this->assertSame($before, NativeSigningReminder::snapshot($fixture));
                }
            }
        }
    }

    public function test_generation_zero_controlled_pivot_drift_uses_actual_native_http_409_before_callback(): void
    {
        $fixture = NativeSigningReminder::fixture();
        $before = NativeSigningReminder::snapshot($fixture);
        $payload = NativeSigningReminder::payload($fixture);
        $writer = $this->startWorkers([['role_loss_hold', $payload]])[0];
        $this->assertHolding($writer);
        $request = $this->startWorkers([['remind_http', [...$payload, 'row_revision' => 9000]]]);
        $this->assertBlocked($request);
        $this->releaseWorker($writer);
        $this->results([$writer]);
        $denied = $this->results($request)[0];
        $this->assertSame(409, $denied['result']['status']);
        $this->assertSame(['code', 'message', 'type'], $denied['result']['keys']);
        $this->assertSame('signing_reminder_conflict', $denied['result']['code']);
        $this->assertFalse($denied['result']['etag']);
        $this->assertTrue($denied['result']['no_store']);
        $this->assertSame(0, $denied['observed']['model_count']);
        $this->assertSame(0, $denied['observed']['effect_count']);
        $this->assertSame($before, NativeSigningReminder::snapshot($fixture));
    }

    public function test_original_response_cas_serializes_both_orders_of_real_row_and_reminder_writers(): void
    {
        foreach ([true, false] as $reminderFirst) {
            $fixture = NativeSigningReminder::fixture(participant: ['status' => FormSubmissionParticipant::STATUS_EXPIRED]);
            $payload = NativeSigningReminder::payload($fixture);
            $first = $this->startWorkers([[$reminderFirst ? 'remind_hold' : 'row_edit_hold', $payload]])[0];
            $this->assertHolding($first);
            $second = $this->startWorkers([[$reminderFirst ? 'row_edit' : 'remind', $payload]]);
            $this->assertBlocked($second);
            $this->releaseWorker($first);
            $winner = $this->results([$first])[0];
            $denied = $this->results($second)[0];
            $this->assertSame(2, $winner['result']['data']['submission_revision']);
            $this->assertSame(412, $denied['status']);
            $this->assertCount($reminderFirst ? 1 : 0, NativeSigningReminder::publications($fixture));
            $this->assertSame($reminderFirst ? 'Private answer' : 'Competing native reminder row writer', $fixture['row']->fresh()->data['answer']);
        }
    }

    public function test_distinct_actor_and_primary_workspace_quota_writers_cannot_both_take_the_last_pooled_slot(): void
    {
        foreach ([true, false] as $reminderFirst) {
            $fixture = NativeSigningReminder::fixture(participant: ['status' => FormSubmissionParticipant::STATUS_EXPIRED]);
            $owner = $fixture['actor'];
            $fixture['actor'] = User::factory()->create();
            $fixture['workspace']->users()->attach($fixture['actor'], ['role' => 'user']);
            $workspace = Workspace::create(['name' => 'Native reminder pooled contender']);
            $workspace->users()->attach($owner, ['role' => 'admin']);
            $form = Form::factory()->forWorkspace($workspace)->createdBy($owner)->create(['properties' => []]);
            $peer = [
                'actor' => $owner, 'workspace' => $workspace, 'form' => $form,
                'row' => $form->submissions()->create(['data' => [], 'status' => 'completed', 'is_signed' => false])->refresh(),
            ];
            $this->assertNotSame($fixture['actor']->id, $peer['actor']->id);
            $this->assertNotSame($fixture['workspace']->id, $peer['workspace']->id);
            $winner = $this->startWorkers([[
                $reminderFirst ? 'remind_hold' : 'quota_write_hold',
                NativeSigningReminder::payload($reminderFirst ? $fixture : $peer),
            ]])[0];
            $this->assertHolding($winner);
            $contender = $this->startWorkers([[
                $reminderFirst ? 'quota_write' : 'remind',
                NativeSigningReminder::payload($reminderFirst ? $peer : $fixture),
            ]]);
            $this->assertBlocked($contender);
            $this->releaseWorker($winner);
            $this->assertSame(2, $this->results([$winner])[0]['result']['data']['submission_revision']);
            $this->assertSame(PlanLimitException::class, $this->results($contender)[0]['exception']);
            $this->assertSame(1, PlanPolicy::signedSubmissionsUsed($fixture['workspace']->fresh()));
            $this->assertCount($reminderFirst ? 1 : 0, NativeSigningReminder::publications($fixture));
            $this->assertSame(!$reminderFirst, $peer['row']->fresh()->is_signed);
        }
    }

    public function test_postcommit_queue_history_failure_remains_a_real_prepared_http_acknowledgement(): void
    {
        $fixture = NativeSigningReminder::fixture();
        Event::listen(\Illuminate\Queue\Events\JobQueueing::class, static function (): never {
            throw new \App\Service\Plans\EntitlementException(\App\Service\Plans\EntitlementFailure::HistoryChanged);
        });
        $response = NativeSigningReminder::closedHttp(NativeSigningReminder::http($fixture));
        $this->assertSame(200, $response['status']);
        $this->assertSame(1, $response['reminded']);
        $this->assertNull($response['code']);
        $publication = NativeSigningReminder::publications($fixture)->sole();
        $this->assertSame(SigningReminderPublication::PENDING, $publication->state);
        $this->assertNotNull($publication->envelope);
        $this->assertNotNull($fixture['participant']->fresh()->last_reminded_at);
    }

    protected function workerScript(): string
    {
        return 'tests/Postgres/native-signing-remind-worker.php';
    }

    protected function additionalWorkerConfiguration(): array
    {
        return [
            'plans' => config('plans'),
            'signing' => config('signing'),
            'messaging' => config('messaging'),
            'queue.connections.database.queue' => config('queue.connections.database.queue'),
        ];
    }

    private function assertReleased(NativeSigningReminderProbe $probe): void
    {
        foreach ([...$probe->logs, ...$probe->effects] as $effect) {
            $this->assertSame(0, $effect['transaction']);
            $this->assertFalse($effect['quota']);
            $this->assertTrue($effect['released']);
        }
        $this->assertSame(['transaction' => 0, 'quota' => false, 'released' => true], $probe->boundary());
    }
}
