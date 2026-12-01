<?php

namespace Tests\Postgres;

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageBody;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Forms\SigningReminderPublication;
use App\Models\Messaging\MessagingConsent;
use App\Models\Messaging\MessagingDelivery;
use App\Models\Messaging\MessagingSuppression;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\Submissions\SigningFlowOperations;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\PlanUsageCounter;
use App\Services\Messaging\DeliveryLedger;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use App\Services\Signing\SigningReminderAttempt;
use App\Services\Signing\SigningReminderDiagnostics;
use App\Services\Signing\SigningReminderPublisher;
use App\Services\Signing\SigningReminderRevoked;
use Carbon\CarbonImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Mail\Events\MessageSent;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use LogicException;
use PDOException;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Helpers\McpOperationsPostgresTestCase;
use Tests\Helpers\NativeSigningCancellation;
use Tests\Helpers\NativeSigningReminder;
use Tests\Helpers\NativeSigningReminderProbe;

final class NativeSigningReminderPublicationTest extends McpOperationsPostgresTestCase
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
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    public function test_actual_database_job_and_normal_worker_use_real_mail_callbacks_after_release(): void
    {
        $fixtureJobs = DB::table('jobs')->where('queue', 'native-reminder-fixtures')->count();
        $fixture = NativeSigningReminder::fixture();
        $this->assertGreaterThan($fixtureJobs, DB::table('jobs')->where('queue', 'native-reminder-fixtures')->count());
        $this->assertSame(0, DB::table('jobs')->where('queue', config('queue.connections.database.queue'))->count());
        NativeSigningReminder::remind($fixture);
        $publication = NativeSigningReminder::publications($fixture)->sole();
        $before = $fixture['participant']->fresh()->getRawOriginal();
        $worker = $this->startWorkers([['queue_worker', NativeSigningReminder::payload($fixture)]]);
        $receipt = $this->results($worker)[0];
        $this->assertSame(0, $receipt['result']['exit']);
        $this->assertSame(1, $receipt['observed']['mail_calls'], json_encode($receipt['observed']['publications'], JSON_THROW_ON_ERROR));
        $this->assertSame(0, $receipt['observed']['provider_calls']);
        $this->assertSame(SigningReminderPublication::ACCEPTED, $publication->fresh()->state);
        $this->assertNull($publication->fresh()->envelope);
        $email = EmailMessage::findOrFail($publication->fresh()->email_message_id);
        $this->assertSame('system.signing-invitation', $email->template_key);
        $this->assertSame(EmailMessage::CATEGORY_TRANSACTIONAL, $email->category);
        $this->assertSame(EmailMessage::INITIATION_REQUESTED, $email->initiation);
        $this->assertNotNull($email->sent_at);
        $this->assertSame($before, $fixture['participant']->fresh()->getRawOriginal());
        foreach ($receipt['observed']['effects'] as $effect) {
            $this->assertSame(0, $effect['transaction']);
            $this->assertTrue($effect['released']);
        }
        $this->assertSame(SigningReminderPublication::ACCEPTED, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        $this->assertSame([], NativeSigningReminder::$mailCalls);
    }

    public function test_real_crash_after_business_commit_is_recovered_by_the_maintained_command_without_rotating_again(): void
    {
        $fixture = NativeSigningReminder::fixture();
        $publication = $this->crashAfterPreparation($fixture)->sole();
        $before = $fixture['participant']->fresh()->getRawOriginal();
        $this->assertSame(SigningReminderPublication::PENDING, $publication->state);
        $this->assertSame(0, DB::table('jobs')->where('queue', config('queue.connections.database.queue'))->count());
        $this->assertSame(0, Artisan::call('formy:maintain-signing-reminder-publications', ['--limit' => '100']));
        $this->assertTrue(str_contains(Artisan::output(), 'Queued is not delivered.'));
        $jobs = DB::table('jobs')->where('queue', config('queue.connections.database.queue'))->get();
        $this->assertCount(1, $jobs->filter(static function ($job) use ($publication): bool {
            $payload = json_decode($job->payload, true, 32, JSON_THROW_ON_ERROR);
            return $payload['displayName'] === \App\Jobs\Signing\PublishSigningReminder::class
                && str_contains($payload['data']['command'], $publication->uuid);
        }));
        $this->assertLessThanOrEqual(SigningReminderPublisher::MAX_MAINTENANCE_BATCH, $jobs->count());
        $worker = $this->startWorkers([['queue_worker_drain', NativeSigningReminder::payload($fixture)]]);
        $receipt = $this->results($worker)[0];
        $this->assertSame(0, $receipt['result']['exit']);
        $this->assertGreaterThanOrEqual(1, $receipt['observed']['mail_calls']);
        $this->assertSame(SigningReminderPublication::ACCEPTED, $publication->fresh()->state);
        $this->assertNotNull(EmailMessage::findOrFail($publication->fresh()->email_message_id)->sent_at);
        $this->assertSame($before, $fixture['participant']->fresh()->getRawOriginal());
        $this->assertSame(SigningReminderPublication::ACCEPTED, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        $this->assertSame([], NativeSigningReminder::$mailCalls);
    }

    public function test_started_attempt_crash_is_unknown_and_never_replayed_when_a_lease_expires(): void
    {
        $fixture = $this->phoneFixture();
        $publication = $this->crashAfterPreparation($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
        $payload = [...NativeSigningReminder::payload($fixture), 'publication_uuid' => $publication->uuid];
        $first = $this->startWorkers([['admit_hold', $payload]])[0];
        $this->assertHolding($first);
        $second = $this->startWorkers([['publish', $payload]]);
        $this->assertBlocked($second);
        $this->releaseWorker($first);
        $this->assertTrue($this->results([$first])[0]['result']['admitted']);
        $this->assertSame(0, $this->results($second)[0]['observed']['provider_calls']);
        $this->assertSame(1, $this->credits($fixture));
        Carbon::setTestNow(now()->addSeconds(SigningReminderPublisher::ATTEMPT_GRACE_SECONDS + 1));
        CarbonImmutable::setTestNow(Carbon::now());
        Http::fake(static fn () => throw new \RuntimeException('An admitted reminder was replayed.'));
        $this->assertSame(SigningReminderPublication::UNKNOWN, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        $this->assertNull($publication->fresh()->envelope);
        $this->assertNull($publication->fresh()->credit_refunded_at);
        $this->assertSame(1, $this->credits($fixture));
        $this->assertSame(SigningReminderPublication::UNKNOWN, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        Http::assertNothingSent();
    }

    public function test_a_process_lost_at_the_controlled_provider_edge_is_held_unknown_not_replayed(): void
    {
        $fixture = $this->phoneFixture('micropay');
        $publication = $this->crashAfterPreparation($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
        $worker = $this->startWorkers([['provider_crash', [
            ...NativeSigningReminder::payload($fixture), 'publication_uuid' => $publication->uuid,
        ]]]);
        $observed = $this->results($worker)[0];
        $this->assertTrue($observed['result']['controlled_edge_reached']);
        $this->assertSame(1, $observed['observed']['provider_calls']);
        $this->assertSame(SigningReminderPublication::ATTEMPT_STARTED, $publication->fresh()->state);
        $this->assertNull(MessagingDelivery::where('uuid', $publication->fresh()->messaging_delivery_uuid)->firstOrFail()->result_status);
        Carbon::setTestNow(now()->addSeconds(SigningReminderPublisher::ATTEMPT_GRACE_SECONDS + 1));
        CarbonImmutable::setTestNow(Carbon::now());
        Http::fake();
        $this->assertSame(SigningReminderPublication::UNKNOWN, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        $this->assertSame(1, $this->credits($fixture));
        $this->assertNull($publication->fresh()->credit_refunded_at);
        $this->assertNull($publication->fresh()->envelope);
        Http::assertNothingSent();
    }

    public function test_after_commit_cannot_consume_transport_until_its_actual_root_run_returns(): void
    {
        $fixture = $this->phoneFixture();
        $publication = $this->crashAfterPreparation($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
        $claimed = NativeSigningReminder::claim($publication);
        $attempt = SigningReminderAttempt::prepare($claimed, $claimed->claim_token);
        $rejected = false;
        $boundary = null;
        Event::listen('eloquent.updated: '.SigningReminderPublication::class, static function ($row) use ($attempt, &$rejected, &$boundary): void {
            if ($row->state !== SigningReminderPublication::ATTEMPT_STARTED) {
                return;
            }
            DB::afterCommit(static function () use ($attempt, &$rejected, &$boundary): void {
                $boundary = [DB::transactionLevel(), app(NativeEntitlementRoots::class)->current()];
                try {
                    $attempt->dispatcher()->sendSigningReminderAttempt($attempt);
                } catch (LogicException) {
                    $rejected = true;
                }
            });
        });
        Http::fake(['*' => Http::response(['sid' => 'SM'.str_repeat('1', 32)], 201)]);
        $this->assertTrue($attempt->admit());
        $this->assertTrue($rejected);
        $this->assertSame([0, null], $boundary);
        Http::assertNothingSent();
        $result = $attempt->dispatcher()->sendSigningReminderAttempt($attempt);
        $this->assertTrue($result->accepted);
        $this->assertFalse($result->delivered);
        Http::assertSentCount(1);
        try {
            $attempt->dispatcher()->sendSigningReminderAttempt($attempt);
            $this->fail('A transport permit was consumed twice.');
        } catch (LogicException) {
            Http::assertSentCount(1);
        }
    }

    public function test_a_reconnected_pdo_cannot_reuse_an_admitted_in_process_attempt(): void
    {
        $fixture = $this->phoneFixture();
        $publication = $this->crashAfterPreparation($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
        $claimed = NativeSigningReminder::claim($publication);
        $attempt = SigningReminderAttempt::prepare($claimed, $claimed->claim_token);
        $this->assertTrue($attempt->admit());
        DB::disconnect();
        Http::fake();
        try {
            $attempt->dispatcher()->sendSigningReminderAttempt($attempt);
            $this->fail('An attempt crossed its PDO lifetime.');
        } catch (LogicException) {
            Http::assertNothingSent();
        }
        $this->assertSame(SigningReminderPublication::ATTEMPT_STARTED, $publication->fresh()->state);
    }

    public function test_real_admission_save_veto_rolls_back_credit_ledger_and_inactive_suppression_fence(): void
    {
        $fixture = $this->phoneFixture('micropay');
        $publication = $this->crashAfterPreparation($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
        $claimed = NativeSigningReminder::claim($publication);
        $attempt = SigningReminderAttempt::prepare($claimed, $claimed->claim_token);
        $deliveries = DB::table('messaging_deliveries')->count();
        Event::listen('eloquent.updating: '.SigningReminderPublication::class, static fn ($row) =>
            $row->id === $publication->id && $row->state === SigningReminderPublication::ATTEMPT_STARTED ? false : null);
        try {
            $attempt->admit();
            $this->fail('An admission save veto was acknowledged.');
        } catch (\RuntimeException $exception) {
            $this->assertSame('Reminder publication save was cancelled.', $exception->getMessage());
        }
        $this->assertSame(0, $this->credits($fixture));
        $this->assertSame($deliveries, DB::table('messaging_deliveries')->count());
        $hash = RecipientConsent::fingerprint(PhoneNumber::parse($fixture['participant']->phone));
        $this->assertFalse(MessagingSuppression::where('channel', 'sms')->where('recipient_hash', $hash)->exists());
        $this->assertSame(SigningReminderPublication::CLAIMED, $publication->fresh()->state);
        $this->assertNull($publication->fresh()->credit_receipt);
        try {
            $attempt->dispatcher()->sendSigningReminderAttempt($attempt);
            $this->fail('A rolled-back attempt retained transport authority.');
        } catch (LogicException) {
            $this->addToAssertionCount(1);
        }
    }

    public function test_a_stale_claim_cannot_admit_after_a_real_publisher_takes_over(): void
    {
        $fixture = $this->phoneFixture();
        $publication = $this->crashAfterPreparation($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
        $claimed = NativeSigningReminder::claim($publication);
        $stale = SigningReminderAttempt::prepare($claimed, $claimed->claim_token);
        Carbon::setTestNow(now()->addSeconds(SigningReminderPublisher::CLAIM_SECONDS + 1));
        CarbonImmutable::setTestNow(Carbon::now());
        Http::fake(['*' => Http::response(['sid' => 'SM'.str_repeat('a', 32)], 201)]);
        $this->assertSame(SigningReminderPublication::ACCEPTED, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        try {
            $stale->admit();
            $this->fail('A stale claim admitted a second transport.');
        } catch (SigningReminderRevoked $exception) {
            $this->assertSame('claim_lost', $exception->reason);
        }
        $this->assertSame(SigningReminderPublication::ACCEPTED, $publication->fresh()->state);
        $this->assertSame(1, $this->credits($fixture));
        Http::assertSentCount(1);
    }

    #[DataProvider('ledgerVetoes')]
    public function test_real_ledger_create_veto_does_not_admit_transport_or_keep_a_charge(bool $phone): void
    {
        $fixture = $phone ? $this->phoneFixture('micropay') : NativeSigningReminder::fixture();
        $publication = $this->crashAfterPreparation($fixture)
            ->firstWhere('channel', $phone ? FormSigningStep::CHANNEL_SMS : FormSigningStep::CHANNEL_EMAIL);
        $claimed = NativeSigningReminder::claim($publication);
        $attempt = SigningReminderAttempt::prepare($claimed, $claimed->claim_token);
        $model = $phone ? MessagingDelivery::class : EmailMessage::class;
        $count = $model::count();
        Event::listen('eloquent.creating: '.$model, static fn () => false);
        try {
            $attempt->admit();
            $this->fail('A cancelled real ledger insertion admitted transport.');
        } catch (\RuntimeException $exception) {
            $this->assertSame(
                $phone ? 'Reminder messaging ledger save was cancelled.' : 'Reminder email ledger save was cancelled.',
                $exception->getMessage(),
            );
        }
        $this->assertSame($count, $model::count());
        $this->assertSame(0, $this->credits($fixture));
        $this->assertSame(SigningReminderPublication::CLAIMED, $publication->fresh()->state);
        $this->assertNull($publication->fresh()->attempt_started_at);
        $this->assertNull($publication->fresh()->credit_receipt);
        $this->assertSame([], NativeSigningReminder::$mailCalls);
    }

    public static function ledgerVetoes(): array
    {
        return [[true], [false]];
    }

    public function test_real_cancellation_invalidates_unstarted_intent_without_retargeting_or_credit(): void
    {
        $fixture = $this->phoneFixture();
        $publications = $this->crashAfterPreparation($fixture);
        $fixture['row']->refresh();
        app(SigningFlowOperations::class)->cancel(
            $fixture['actor'],
            $fixture['form'],
            $fixture['row']->id,
            $fixture['form']->definition_revision,
            $fixture['row']->submission_revision,
        );
        Http::fake();
        foreach ($publications as $publication) {
            $this->assertSame(SigningReminderPublication::CANCELLED, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
            $this->assertNull($publication->fresh()->envelope);
            $this->assertNull($publication->fresh()->attempt_started_at);
        }
        Http::assertNothingSent();
        $this->assertSame(0, $this->credits($fixture));
        $this->assertSame([], NativeSigningReminder::$mailCalls);
    }

    #[DataProvider('revokedBindings')]
    public function test_unstarted_publication_rechecks_original_actor_target_recipient_token_and_renderer(string $change): void
    {
        $fixture = $this->phoneFixture();
        $publications = $this->crashAfterPreparation($fixture);
        $participant = $fixture['participant']->fresh();
        match ($change) {
            'actor' => $fixture['actor']->forceFill(['blocked_at' => now()])->save(),
            'form' => app(FormDefinitionOperations::class)->locked(
                $fixture['actor'],
                $fixture['form'],
                $fixture['form']->definition_revision,
                static fn ($form) => $form->forceFill(['title' => 'A different reviewed form definition'])->save(),
            ),
            'recipient' => $participant->forceFill(['email' => 'changed-recipient@example.test'])->save(),
            'token' => $participant->forceFill(['access_token_hash' => hash('sha256', 'another-token')])->save(),
            'decision' => $participant->forceFill([
                'decision' => FormSubmissionParticipant::DECISION_APPROVED,
                'status' => FormSubmissionParticipant::STATUS_COMPLETED,
            ])->save(),
            'renderer' => config(['app.name' => 'Different reminder renderer']),
        };
        $before = $fixture['participant']->fresh()->getRawOriginal();
        Http::fake();
        foreach ($publications as $publication) {
            $this->assertSame(SigningReminderPublication::CANCELLED, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
            $this->assertNull($publication->fresh()->envelope);
            $this->assertNull($publication->fresh()->attempt_started_at);
        }
        $this->assertSame($before, $fixture['participant']->fresh()->getRawOriginal());
        $this->assertSame(0, $this->credits($fixture));
        $this->assertSame([], NativeSigningReminder::$mailCalls);
        Http::assertNothingSent();
    }

    public static function revokedBindings(): array
    {
        return [['actor'], ['form'], ['recipient'], ['token'], ['decision'], ['renderer']];
    }

    #[DataProvider('legacyOutcomes')]
    public function test_actual_legacy_driver_observations_distinguish_refusal_from_held_uncertainty(
        string $provider,
        int $status,
        array $body,
        string $expected,
        int $charged,
    ): void {
        $fixture = $this->phoneFixture($provider);
        Http::fake(['*' => Http::response($body, $status)]);
        $probe = new NativeSigningReminderProbe($fixture);
        $this->assertSame(1, NativeSigningReminder::remind($fixture)['reminded']);
        $probe->enabled = false;
        $publication = NativeSigningReminder::publications($fixture)->firstWhere('channel', $fixture['participant']->delivery_channel);
        $this->assertSame($expected, $publication->state);
        $this->assertSame($charged, $this->credits($fixture));
        $this->assertSame($charged === 0, $publication->credit_refunded_at !== null);
        $this->assertNull($publication->envelope);
        $this->assertFalse($publication->outcome['delivered']);
        Http::assertSentCount(1);
        app(SigningReminderPublisher::class)->publish($publication->uuid);
        Http::assertSentCount(1);
        $this->assertSame($charged, $this->credits($fixture));
        foreach ($probe->effects as $effect) {
            $this->assertTrue($effect['released']);
        }
        foreach ([$probe->logs, $publication->outcome, $fixture['participant']->fresh()->meta] as $value) {
            $this->assertFalse(str_contains(json_encode($value, JSON_THROW_ON_ERROR), 'PRIVATE_PROVIDER_ECHO'));
        }
    }

    public static function legacyOutcomes(): array
    {
        $cases = [
            ['twilio', 201, ['sid' => 'SM'.str_repeat('a', 32)], SigningReminderPublication::ACCEPTED, 1],
            ['green_api', 200, ['idMessage' => 'BAE5F4886F6F2D05'], SigningReminderPublication::ACCEPTED, 1],
            ['twilio', 400, ['code' => 21610, 'message' => 'PRIVATE_PROVIDER_ECHO'], SigningReminderPublication::REFUSED, 0],
            ['twilio', 429, ['code' => 20429], SigningReminderPublication::REFUSED, 0],
            ['twilio', 500, ['code' => 21610], SigningReminderPublication::UNKNOWN, 1],
            ['twilio', 408, ['code' => 21610], SigningReminderPublication::UNKNOWN, 1],
            ['twilio', 400, ['code' => 'https://example.test/PRIVATE_PROVIDER_ECHO'], SigningReminderPublication::UNKNOWN, 1],
            ['green_api', 400, ['message' => 'PRIVATE_PROVIDER_ECHO'], SigningReminderPublication::REFUSED, 0],
            ['green_api', 500, ['message' => 'PRIVATE_PROVIDER_ECHO'], SigningReminderPublication::UNKNOWN, 1],
            ['green_api', 408, ['message' => 'PRIVATE_PROVIDER_ECHO'], SigningReminderPublication::UNKNOWN, 1],
            ['green_api', 429, ['message' => 'PRIVATE_PROVIDER_ECHO'], SigningReminderPublication::UNKNOWN, 1],
        ];
        foreach (['twilio' => 'sid', 'green_api' => 'idMessage'] as $provider => $key) {
            foreach ([true, false, 123456789, [], ['nested' => 'PRIVATE_PROVIDER_ECHO'], (object) ['id' => 'PRIVATE_PROVIDER_ECHO'], null, '', '   '] as $id) {
                $cases[] = [$provider, 200, [$key => $id], SigningReminderPublication::UNKNOWN, 1];
            }
            $cases[] = [$provider, 200, [], SigningReminderPublication::UNKNOWN, 1];
        }

        return $cases;
    }

    public function test_native_phone_canaries_do_not_enter_real_driver_logs_or_audit_but_raw_context_cannot_tag_ordinary_messages(): void
    {
        foreach (['twilio', 'green_api'] as $provider) {
            $fixture = $this->phoneFixture($provider);
            $probe = new NativeSigningReminderProbe($fixture);
            Http::fake(static fn () => throw new ConnectionException('https://example.test/signing/PRIVATE_LINK NATIVE_REMINDER_PHONE_CREDENTIAL_CANARY'));
            NativeSigningReminder::remind($fixture);
            $probe->enabled = false;
            $publication = NativeSigningReminder::publications($fixture)->firstWhere('channel', $fixture['participant']->delivery_channel);
            $this->assertSame(SigningReminderPublication::UNKNOWN, $publication->state);
            foreach ([$probe->logs, $publication->outcome, $fixture['participant']->fresh()->meta] as $value) {
                $encoded = json_encode($value, JSON_THROW_ON_ERROR);
                $this->assertFalse(str_contains($encoded, 'PRIVATE_LINK'));
                $this->assertFalse(str_contains($encoded, 'NATIVE_REMINDER_PHONE_CREDENTIAL_CANARY'));
            }
            $ordinary = new \App\Services\Messaging\OutboundMessage(
                PhoneNumber::parse('+972506793057'),
                $fixture['participant']->delivery_channel,
                'ordinary',
                context: ['native_reminder' => true, 'publication_uuid' => $publication->uuid],
            );
            $this->assertFalse(SigningReminderDiagnostics::isNativePhone($ordinary));
        }
    }

    public function test_native_diagnostic_identity_belongs_only_to_the_exact_consumed_message(): void
    {
        $fixture = $this->phoneFixture();
        $publication = $this->crashAfterPreparation($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
        $claimed = NativeSigningReminder::claim($publication);
        $attempt = SigningReminderAttempt::prepare($claimed, $claimed->claim_token);
        $this->assertTrue($attempt->admit());
        $message = $attempt->phoneForTransport();
        SigningReminderDiagnostics::registerPhone($attempt, $message);
        $this->assertTrue(SigningReminderDiagnostics::isNativePhone($message));
        $copies = [clone $message, unserialize(serialize($message))];
        foreach ($copies as $copy) {
            $this->assertFalse(SigningReminderDiagnostics::isNativePhone($copy));
            try {
                SigningReminderDiagnostics::registerPhone($attempt, $copy);
                $this->fail('Copied raw context inherited native diagnostic identity.');
            } catch (LogicException) {
                $this->assertFalse(SigningReminderDiagnostics::isNativePhone($copy));
            }
        }
        Http::assertNothingSent();
    }

    public function test_refusal_refunds_only_the_captured_original_month_once_after_calendar_rollover(): void
    {
        Carbon::setTestNow('2026-09-30 23:59:59');
        CarbonImmutable::setTestNow('2026-09-30 23:59:59');
        $fixture = $this->phoneFixture();
        PlanUsageCounter::increment('workspace', $fixture['workspace']->id, PlanUsageCounter::METRIC_MESSAGING_CREDITS, 7, '2026-10');
        Http::fake(static function () {
            Carbon::setTestNow('2026-10-01 00:00:01');
            CarbonImmutable::setTestNow('2026-10-01 00:00:01');
            return Http::response(['code' => 21610], 400);
        });
        NativeSigningReminder::remind($fixture);
        $publication = NativeSigningReminder::publications($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
        $this->assertSame('2026-09', $publication->creditReceipt()->period);
        $this->assertSame(0, $this->credits($fixture, '2026-09'));
        $this->assertSame(7, $this->credits($fixture, '2026-10'));
        $this->assertNotNull($publication->credit_refunded_at);
        app(SigningReminderPublisher::class)->publish($publication->uuid);
        $this->assertSame(7, $this->credits($fixture, '2026-10'));
    }

    public function test_receipt_reconciliation_can_upgrade_unknown_without_a_second_provider_call(): void
    {
        $fixture = $this->phoneFixture('micropay');
        $publication = $this->crashAfterPreparation($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
        $claimed = NativeSigningReminder::claim($publication);
        $attempt = SigningReminderAttempt::prepare($claimed, $claimed->claim_token);
        $this->assertTrue($attempt->admit());
        Carbon::setTestNow(now()->addSeconds(SigningReminderPublisher::ATTEMPT_GRACE_SECONDS + 1));
        CarbonImmutable::setTestNow(Carbon::now());
        $this->assertSame(SigningReminderPublication::UNKNOWN, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        app(DeliveryLedger::class)->complete($attempt->delivery(), \App\Services\Messaging\MessageResult::accepted('micropay', (string) $attempt->delivery()->id));
        Http::fake();
        $this->assertSame(SigningReminderPublication::ACCEPTED, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        Http::assertNothingSent();
        $this->assertSame(1, $this->credits($fixture));
        $this->assertNull($publication->fresh()->credit_refunded_at);
    }

    #[DataProvider('metaReceiptOrders')]
    public function test_actual_meta_ledger_receipts_order_around_the_transport_result_without_refunding_async_failure(
        string $status,
        bool $beforeResult,
        string $expected,
    ): void {
        $fixture = $this->phoneFixture('meta_cloud');
        $record = static function (MessagingDelivery $delivery) use ($status): void {
            // A controlled normalized receipt exercises the real ledger, not
            // the separate webhook authentication or a provider network.
            app(DeliveryLedger::class)->recordMetaStatus([
                'waba_id' => $delivery->waba_id,
                'sender_phone_number_id' => $delivery->sender_phone_number_id,
                'provider_message_id' => 'wamid.native_reminder_'.str_replace('-', '', $delivery->uuid),
                'recipient_hash' => $delivery->recipient_hash,
                'correlation_uuid' => $delivery->uuid,
                'status' => $status,
                'occurred_at' => now()->timestamp,
                'error_code' => $status === 'failed' ? '131026' : null,
            ]);
        };
        Http::fake(static function ($request) use ($beforeResult, $record) {
            if ($beforeResult) {
                $record(MessagingDelivery::where('uuid', $request->data()['biz_opaque_callback_data'])->firstOrFail());
            }
            return Http::response(['error' => ['code' => 190]], 500);
        });
        NativeSigningReminder::remind($fixture);
        $publication = NativeSigningReminder::publications($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_WHATSAPP);
        if (!$beforeResult) {
            $this->assertSame(SigningReminderPublication::UNKNOWN, $publication->state);
            $record(MessagingDelivery::where('uuid', $publication->messaging_delivery_uuid)->firstOrFail());
        }
        $this->assertSame($expected, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        $this->assertSame(1, $this->credits($fixture));
        $this->assertNull($publication->fresh()->credit_refunded_at);
        $this->assertNull($publication->fresh()->envelope);
        Http::assertSentCount(1);
    }

    public static function metaReceiptOrders(): array
    {
        return [
            ['sent', true, SigningReminderPublication::ACCEPTED],
            ['delivered', false, SigningReminderPublication::ACCEPTED],
            ['failed', true, SigningReminderPublication::UNKNOWN],
            ['failed', false, SigningReminderPublication::UNKNOWN],
        ];
    }

    #[DataProvider('settlementOutcomes')]
    public function test_real_participant_audit_veto_rolls_back_settlement_and_recovers_from_evidence_without_resending(
        int $status,
        array $body,
        string $expected,
        int $charged,
    ): void {
        $fixture = $this->phoneFixture('micropay');
        $publication = $this->crashAfterPreparation($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
        $before = $fixture['participant']->fresh()->getRawOriginal();
        $veto = true;
        Event::listen('eloquent.updating: '.FormSubmissionParticipant::class, static function ($participant) use ($fixture, &$veto): ?bool {
            return $veto && $participant->id === $fixture['participant']->id && $participant->isDirty('meta') ? false : null;
        });
        Http::fake(static function () use ($fixture, $body, $status) {
            if (isset($body['data']['taskId'])) {
                $body['data']['taskId'] = (string) MessagingDelivery::where('workspace_id', $fixture['workspace']->id)->sole()->id;
            }
            return Http::response($body, $status);
        });
        try {
            app(SigningReminderPublisher::class)->publish($publication->uuid);
            $this->fail('A real delivery-audit veto was acknowledged as settled.');
        } catch (\RuntimeException $exception) {
            $this->assertSame('Reminder delivery audit save was cancelled.', $exception->getMessage());
        }
        Http::assertSentCount(1);
        $this->assertSame(SigningReminderPublication::ATTEMPT_STARTED, $publication->fresh()->state);
        $this->assertNotNull($publication->fresh()->envelope);
        $this->assertNull($publication->fresh()->credit_refunded_at);
        $this->assertSame(1, $this->credits($fixture));
        $this->assertSame($before, $fixture['participant']->fresh()->getRawOriginal());
        $veto = false;
        Carbon::setTestNow(now()->addSeconds(SigningReminderPublisher::ATTEMPT_GRACE_SECONDS + 1));
        CarbonImmutable::setTestNow(Carbon::now());
        $this->assertSame($expected, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        $this->assertNull($publication->fresh()->envelope);
        $this->assertSame($charged, $this->credits($fixture));
        $this->assertSame($charged === 0, $publication->fresh()->credit_refunded_at !== null);
        $this->assertSame($expected, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        $this->assertSame($charged, $this->credits($fixture));
        Http::assertSentCount(1);
    }

    public static function settlementOutcomes(): array
    {
        return [
            [200, ['status' => 1, 'message' => 'OK', 'data' => ['taskId' => '12345']], SigningReminderPublication::ACCEPTED, 1],
            [429, ['message' => 'PRIVATE_PROVIDER_ECHO'], SigningReminderPublication::REFUSED, 0],
            [500, ['message' => 'PRIVATE_PROVIDER_ECHO'], SigningReminderPublication::UNKNOWN, 1],
        ];
    }

    public function test_missing_original_counter_is_not_a_fictitious_refund_and_remains_recoverable(): void
    {
        $fixture = $this->phoneFixture('micropay');
        $publication = $this->crashAfterPreparation($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
        $claimed = NativeSigningReminder::claim($publication);
        $attempt = SigningReminderAttempt::prepare($claimed, $claimed->claim_token);
        $this->assertTrue($attempt->admit());
        Http::fake(['*' => Http::response(['status' => 0], 200)]);
        $this->assertFalse($attempt->dispatcher()->sendSigningReminderAttempt($attempt)->accepted);
        $period = $publication->fresh()->creditReceipt()->period;
        // Controlled corruption proves missing accounting cannot acknowledge a refund.
        $this->assertSame(1, DB::table('plan_usage_counters')
            ->where('scope_type', 'workspace')->where('scope_id', $fixture['workspace']->id)
            ->where('metric', PlanUsageCounter::METRIC_MESSAGING_CREDITS)->where('period', $period)->delete());
        try {
            app(SigningReminderPublisher::class)->publish($publication->uuid);
            $this->fail('Missing accounting was reported as a successful refund.');
        } catch (\RuntimeException $exception) {
            $this->assertSame('The admitted reminder credit cannot be reconciled.', $exception->getMessage());
        }
        $this->assertSame(SigningReminderPublication::ATTEMPT_STARTED, $publication->fresh()->state);
        $this->assertNull($publication->fresh()->credit_refunded_at);
        PlanUsageCounter::increment('workspace', $fixture['workspace']->id, PlanUsageCounter::METRIC_MESSAGING_CREDITS, 1, $period);
        $this->assertSame(SigningReminderPublication::REFUSED, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        $this->assertSame(0, $this->credits($fixture, $period));
        $this->assertNotNull($publication->fresh()->credit_refunded_at);
        $this->assertSame(SigningReminderPublication::REFUSED, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        Http::assertSentCount(1);
    }

    public function test_competing_historical_settlements_refund_the_original_month_only_once_after_actor_revocation(): void
    {
        Carbon::setTestNow('2026-09-30 23:59:59');
        CarbonImmutable::setTestNow('2026-09-30 23:59:59');
        $fixture = $this->phoneFixture('micropay');
        $publication = $this->crashAfterPreparation($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
        $claimed = NativeSigningReminder::claim($publication);
        $attempt = SigningReminderAttempt::prepare($claimed, $claimed->claim_token);
        $this->assertTrue($attempt->admit());
        Http::fake(['*' => Http::response(['status' => 0], 200)]);
        $this->assertFalse($attempt->dispatcher()->sendSigningReminderAttempt($attempt)->accepted);
        $fixture['actor']->forceFill(['blocked_at' => now()])->save();
        PlanUsageCounter::increment('workspace', $fixture['workspace']->id, PlanUsageCounter::METRIC_MESSAGING_CREDITS, 7, '2026-10');
        Carbon::setTestNow('2026-10-01 00:00:01');
        CarbonImmutable::setTestNow('2026-10-01 00:00:01');
        $payload = [...NativeSigningReminder::payload($fixture), 'publication_uuid' => $publication->uuid];
        $first = $this->startWorkers([['settle_hold', $payload]])[0];
        $this->assertHolding($first);
        $second = $this->startWorkers([['publish', $payload]]);
        $this->assertBlocked($second);
        $this->releaseWorker($first);
        foreach ($this->results([$first, ...$second]) as $result) {
            $this->assertSame(SigningReminderPublication::REFUSED, $result['result']['state']);
            $this->assertSame(0, $result['observed']['provider_calls']);
        }
        $this->assertSame(0, $this->credits($fixture, '2026-09'));
        $this->assertSame(7, $this->credits($fixture, '2026-10'));
        $this->assertNotNull($publication->fresh()->credit_refunded_at);
        $this->assertNull($publication->fresh()->envelope);
        Http::assertSentCount(1);
    }

    public function test_historical_settlement_does_not_overwrite_a_new_token_or_require_a_deleted_participant(): void
    {
        foreach ([false, true] as $delete) {
            $fixture = $this->phoneFixture('micropay');
            $publication = $this->crashAfterPreparation($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
            $claimed = NativeSigningReminder::claim($publication);
            $attempt = SigningReminderAttempt::prepare($claimed, $claimed->claim_token);
            $this->assertTrue($attempt->admit());
            Http::fake(['*' => Http::response(['status' => 0], 200)]);
            $attempt->dispatcher()->sendSigningReminderAttempt($attempt);
            $participant = $fixture['participant']->fresh();
            if ($delete) {
                $participant->delete();
            } else {
                $participant->forceFill([
                    'access_token_hash' => hash('sha256', 'different-native-reminder-token'),
                    'meta' => ['delivery' => ['status' => 'newer-attempt']],
                ])->save();
                $before = $participant->fresh()->getRawOriginal();
            }
            $this->assertSame(SigningReminderPublication::REFUSED, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
            $this->assertSame(0, $this->credits($fixture));
            if ($delete) {
                $this->assertNull($participant->fresh());
            } else {
                $this->assertSame($before, $participant->fresh()->getRawOriginal());
            }
            Http::assertSentCount(1);
        }
    }

    public function test_real_mail_acceptance_receipt_recovers_a_later_publication_save_veto_without_resending(): void
    {
        $fixture = NativeSigningReminder::fixture();
        $publication = $this->crashAfterPreparation($fixture)->sole();
        $veto = true;
        Event::listen('eloquent.updating: '.SigningReminderPublication::class, static function ($current) use ($publication, &$veto): ?bool {
            return $veto && $current->id === $publication->id && $current->state === SigningReminderPublication::ACCEPTED ? false : null;
        });
        try {
            app(SigningReminderPublisher::class)->publish($publication->uuid);
            $this->fail('A publication save veto was acknowledged after provider acceptance.');
        } catch (\RuntimeException $exception) {
            $this->assertSame('Reminder publication save was cancelled.', $exception->getMessage());
        }
        $this->assertCount(1, NativeSigningReminder::$mailCalls);
        $this->assertSame(SigningReminderPublication::ATTEMPT_STARTED, $publication->fresh()->state);
        $this->assertNotNull(EmailMessage::findOrFail($publication->fresh()->email_message_id)->sent_at);
        $veto = false;
        $this->assertSame(SigningReminderPublication::ACCEPTED, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        $this->assertCount(1, NativeSigningReminder::$mailCalls);
        $this->assertNull($publication->fresh()->envelope);
    }

    public function test_current_consent_is_fenced_with_an_inactive_sentinel_not_an_invented_grant(): void
    {
        $fixture = $this->phoneFixture('micropay');
        $phone = PhoneNumber::parse($fixture['participant']->phone);
        $hash = RecipientConsent::fingerprint($phone);
        $this->assertFalse(MessagingSuppression::where('recipient_hash', $hash)->exists());
        $consent = MessagingConsent::where('workspace_id', $fixture['workspace']->id)->firstOrFail()->getRawOriginal();
        Http::fake(static fn () => Http::response([
            'status' => 1, 'message' => 'OK',
            'data' => ['taskId' => (string) MessagingDelivery::where('workspace_id', $fixture['workspace']->id)->sole()->id],
        ], 200));
        NativeSigningReminder::remind($fixture);
        $suppression = MessagingSuppression::where('channel', 'sms')->where('recipient_hash', $hash)->firstOrFail();
        $this->assertNull($suppression->last_opt_out_at);
        $this->assertNull($suppression->cleared_at);
        $this->assertFalse($suppression->isActive());
        $this->assertSame($consent, MessagingConsent::findOrFail($consent['id'])->getRawOriginal());
        $this->assertSame(1, $this->credits($fixture));
    }

    #[DataProvider('consentContenders')]
    public function test_genuine_consent_writers_serialize_with_admission_in_both_orders(string $action, bool $admissionFirst): void
    {
        $fixture = $this->phoneFixture('micropay');
        $publication = $this->crashAfterPreparation($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_SMS);
        $payload = [...NativeSigningReminder::payload($fixture), 'publication_uuid' => $publication->uuid];
        $first = $this->startWorkers([[$admissionFirst ? 'publish_hold' : $action.'_hold', $payload]])[0];
        $this->assertHolding($first);
        $second = $this->startWorkers([[$admissionFirst ? $action : 'publish', $payload]]);
        $this->assertBlocked($second);
        $this->releaseWorker($first);
        $a = $this->results([$first])[0];
        $b = $this->results($second)[0];
        $allowed = $admissionFirst || $action === 'consent_restore';
        $this->assertSame($allowed ? 1 : 0, $a['observed']['provider_calls'] + $b['observed']['provider_calls']);
        $this->assertSame($allowed ? SigningReminderPublication::ACCEPTED : SigningReminderPublication::REFUSED, $publication->fresh()->state);
        $this->assertSame($allowed ? 1 : 0, $this->credits($fixture));
    }

    public static function consentContenders(): array
    {
        return [
            ['consent_optout', true], ['consent_optout', false],
            ['consent_revoke', true], ['consent_revoke', false],
            ['consent_restore', true], ['consent_restore', false],
        ];
    }

    public function test_real_ledger_failures_log_only_safe_classification_for_original_and_cloned_mail_objects(): void
    {
        $fixture = NativeSigningReminder::fixture();
        NativeSigningReminder::remind($fixture);
        $publication = NativeSigningReminder::publications($fixture)->sole();
        $link = $publication->envelope['signing_url'];
        $probe = new NativeSigningReminderProbe($fixture);
        Event::listen('eloquent.creating: '.EmailMessageBody::class, static function () use ($link): never {
            throw new QueryException('pgsql', 'insert into email_message_bodies values (?)', [$link], new PDOException('PRIVATE_MAIL_CREDENTIAL_CANARY'));
        });
        Event::listen('eloquent.updating: '.EmailMessage::class, static function () use ($link): never {
            throw new QueryException('pgsql', 'update email_messages set provider_message_id = ?', [$link], new PDOException('PRIVATE_MAIL_CREDENTIAL_CANARY'));
        });
        $this->assertSame(SigningReminderPublication::ACCEPTED, app(SigningReminderPublisher::class)->publish($publication->uuid)->state);
        $probe->enabled = false;
        $original = $probe->mailObjects[MessageSending::class][0];
        $sent = $probe->mailObjects[MessageSent::class][0];
        $this->assertNotSame($original, $sent);
        $this->assertSame(1, count(NativeSigningReminder::$mailCalls));
        $this->assertContains('Could not open an email ledger row', array_column($probe->logs, 'message'));
        $this->assertContains('Could not record an email ledger send', array_column($probe->logs, 'message'));
        $logs = json_encode($probe->logs, JSON_THROW_ON_ERROR);
        $this->assertFalse(str_contains($logs, $link));
        $this->assertFalse(str_contains($logs, 'PRIVATE_MAIL_CREDENTIAL_CANARY'));
        $this->assertFalse(str_contains($logs, 'insert into'));
        $this->assertFalse(str_contains($logs, 'update email_messages'));
    }

    public function test_actual_sentry_http_listeners_apply_the_existing_url_hooks_to_the_native_request(): void
    {
        $fixture = $this->phoneFixture('green_api');
        $previous = \Sentry\SentrySdk::getCurrentHub();
        $client = \Sentry\ClientBuilder::create([
            'dsn' => null,
            'traces_sample_rate' => 1.0,
            'default_integrations' => false,
            'integrations' => [new \Sentry\Laravel\Integration()],
            'before_breadcrumb' => config('sentry.before_breadcrumb'),
            'before_send_transaction' => config('sentry.before_send_transaction'),
        ])->getClient();
        $hub = new \Sentry\State\Hub($client);
        \Sentry\SentrySdk::setCurrentHub($hub);
        try {
            // The owned harness has no DSN. Activate the real SDK feature on
            // its real event dispatcher, with a client that cannot send.
            (new \Sentry\Laravel\Features\HttpClientIntegration(app()))->onBoot(
                Event::getFacadeRoot(),
                Http::getFacadeRoot(),
            );
            $transaction = $hub->startTransaction(\Sentry\Tracing\TransactionContext::make()->setName('native-reminder-owned-edge'));
            $hub->setSpan($transaction);
            Http::fake(['*' => Http::response(['idMessage' => 'BAE5F4886F6F2D05'], 200)]);
            NativeSigningReminder::remind($fixture);
            $link = NativeSigningReminder::publications($fixture)->firstWhere('channel', FormSigningStep::CHANNEL_EMAIL)->envelope['signing_url'];
            $event = null;
            $hub->configureScope(static function (\Sentry\State\Scope $scope) use (&$event): void {
                $event = $scope->applyToEvent(\Sentry\Event::createEvent());
            });
            $http = array_values(array_filter($event->getBreadcrumbs(), static fn ($breadcrumb) => $breadcrumb->getCategory() === 'http'));
            $this->assertNotEmpty($http);
            $metadata = $http[array_key_last($http)]->getMetadata();
            $this->assertTrue(str_ends_with($metadata['url'], '/[redacted]'));
            $this->assertFalse(str_contains(json_encode($metadata, JSON_THROW_ON_ERROR), 'NATIVE_REMINDER_PHONE_CREDENTIAL_CANARY'));
            $this->assertFalse(str_contains(json_encode($metadata, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES), $link));
            $this->assertArrayNotHasKey('body', $metadata);
            $spans = array_values(array_filter($transaction->getSpanRecorder()->getSpans(), static fn ($span) => $span->getOp() === 'http.client'));
            $this->assertNotEmpty($spans);
            $trace = \Sentry\Event::createTransaction();
            $trace->setSpans($spans);
            $scrub = config('sentry.before_send_transaction');
            foreach ($scrub($trace)->getSpans() as $span) {
                $this->assertFalse(str_contains($span->getDescription(), 'NATIVE_REMINDER_PHONE_CREDENTIAL_CANARY'));
                $this->assertFalse(str_contains(json_encode($span->getData(), JSON_THROW_ON_ERROR), 'NATIVE_REMINDER_PHONE_CREDENTIAL_CANARY'));
                $this->assertFalse(str_contains(json_encode($span->getData(), JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES), $link));
            }
            $this->assertFalse(config('sentry.breadcrumbs.sql_bindings'));
            $this->assertFalse(config('sentry.tracing.sql_bindings'));
        } finally {
            \Sentry\SentrySdk::setCurrentHub($previous);
        }
    }

    private function phoneFixture(string $provider = 'twilio'): array
    {
        $channel = in_array($provider, ['green_api', 'meta_cloud'], true)
            ? FormSigningStep::CHANNEL_WHATSAPP : FormSigningStep::CHANNEL_SMS;
        config([
            'messaging.channels.'.$channel.'.driver' => $provider,
            'messaging.channels.'.$channel.'.enabled' => true,
            'messaging.green_api.api_url' => 'https://7107.api.greenapi.com',
            'messaging.green_api.instance_id' => '710722723532',
            'messaging.green_api.api_token' => 'NATIVE_REMINDER_PHONE_CREDENTIAL_CANARY',
            'messaging.micropay.api_token' => 'NATIVE_REMINDER_PHONE_CREDENTIAL_CANARY',
            'messaging.micropay.sender' => 'Formy',
            'messaging.micropay.sender_approved' => true,
            'messaging.channels.sms.all_workspaces' => true,
            'messaging.meta.access_token' => 'NATIVE_REMINDER_PHONE_CREDENTIAL_CANARY',
            'messaging.meta.app_secret' => 'NATIVE_REMINDER_META_FIXTURE_NONCREDENTIAL',
            'messaging.meta.verify_token' => 'native-reminder-verify-fixture',
            'messaging.meta.app_id' => '101',
            'messaging.meta.waba_id' => '202',
            'messaging.meta.phone_number_id' => '303',
            'messaging.meta.sender_ready' => true,
            'messaging.meta.sender' => '+972506793057',
            'messaging.meta.graph_version' => 'v23.0',
            'messaging.meta.template_language' => 'en',
            'messaging.meta.invitation_template' => 'native_reminder_invitation',
        ]);
        NativeSigningCancellation::advanceFixtureConfiguration();
        $fixture = NativeSigningReminder::fixture(participant: [
            'delivery_channel' => $channel,
        ]);
        $this->assertLessThan(10000, $fixture['workspace']->id);
        $phone = PhoneNumber::parse('+97250679'.str_pad((string) $fixture['workspace']->id, 4, '0', STR_PAD_LEFT));
        $this->assertInstanceOf(PhoneNumber::class, $phone);
        $fixture['participant']->forceFill(['phone' => $phone->e164])->save();
        $fixture['participant']->refresh();
        if ($provider === 'meta_cloud') {
            config(['messaging.pilot_workspace_ids' => [$fixture['workspace']->id]]);
            NativeSigningCancellation::advanceFixtureConfiguration();
        }
        if (in_array($provider, ['micropay', 'meta_cloud'], true)) {
            app(RecipientConsent::class)->grant(
                $fixture['workspace']->id,
                $phone,
                $channel,
                'Native reminder qualification',
            );
        }

        return $fixture;
    }

    private function crashAfterPreparation(array $fixture)
    {
        $workers = $this->startWorkers([['prepare_crash', NativeSigningReminder::payload($fixture)]]);
        $this->assertTrue($this->results($workers)[0]['result']['committed']);

        return NativeSigningReminder::publications($fixture);
    }

    private function credits(array $fixture, ?string $period = null): int
    {
        return PlanUsageCounter::used('workspace', $fixture['workspace']->id, PlanUsageCounter::METRIC_MESSAGING_CREDITS, $period);
    }

    protected function workerScript(): string
    {
        return 'tests/Postgres/native-signing-remind-worker.php';
    }

    protected function additionalWorkerConfiguration(): array
    {
        return [
            'plans' => config('plans'), 'signing' => config('signing'), 'messaging' => config('messaging'),
            'queue.connections.database.queue' => config('queue.connections.database.queue'),
        ];
    }
}
