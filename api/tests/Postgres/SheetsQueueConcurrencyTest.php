<?php

namespace Tests\Postgres;

use App\Integrations\Google\Google;
use App\Jobs\Integrations\DeliverDriveSubmissionJob;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Models\Forms\Form;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsMetadataReservation;
use App\Models\Integration\SheetsSubmissionDelivery as Delivery;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Integrations\Drive\DriveDeliveryRegistrar;
use App\Service\Integrations\Sheets\SheetsAttachmentLinks;
use App\Service\Integrations\Sheets\SheetsDeliveryRegistrar;
use App\Service\Integrations\Sheets\SheetsReceiptWriter;
use Illuminate\Contracts\Bus\Dispatcher;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\HandleExceptions;
use Illuminate\Queue\MaxAttemptsExceededException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Process\InputStream;
use Symfony\Component\Process\Process;
use Tests\Helpers\SheetsPostgresGrid;
use Tests\Helpers\SheetsPostgresHarness;
use Tests\Helpers\SheetsProtocolFixture;

require_once __DIR__ . '/../Helpers/SheetsProtocolFixture.php';

class SheetsQueueConcurrencyTest extends TestCase
{
    private Application $app;
    private string $queue;
    private array $workers = [];

    protected function setUp(): void
    {
        parent::setUp();
        if (!getenv('FORMY_DRIVE_PG_DATABASE')) {
            $this->markTestSkipped('Run the guarded scripts/test-sheets-postgres.php launcher.');
        }
        $this->queue = 'sheets-pg-' . bin2hex(random_bytes(16));
        $this->app = SheetsPostgresHarness::boot(['queue' => $this->queue]);
        $this->assertSame('pgsql', DB::connection()->getDriverName());
    }

    protected function tearDown(): void
    {
        try {
            foreach ($this->workers as $worker) {
                if ($worker['process']->isRunning()) {
                    $worker['process']->stop(0.2);
                }
            }
            if (isset($this->app)) {
                while (DB::transactionLevel() > 0) {
                    DB::rollBack();
                }
                SheetsPostgresHarness::assertNoExternalEffects();
                DB::disconnect('sheets-pg-remote');
                DB::disconnect();
                $this->app->flush();
                HandleExceptions::flushState($this);
            }
        } finally {
            parent::tearDown();
        }
    }

    public function test_duplicate_serialized_jobs_contend_in_postgres_but_have_one_sender(): void
    {
        $fixture = $this->fixture();
        $delivery = $fixture->delivery();
        $jobIds = [];
        for ($index = 0; $index < 3; $index++) {
            $jobIds[] = $this->dispatch($delivery);
        }
        $this->assertCount(3, array_unique($jobIds));
        foreach (DB::table('test_sheets_jobs')->whereIn('id', $jobIds)->get() as $queued) {
            $payload = json_decode($queued->payload, true, 512, JSON_THROW_ON_ERROR);
            $this->assertSame(DeliverSheetsItemRowsJob::class, $payload['data']['commandName']);
            $job = unserialize($payload['data']['command'], ['allowed_classes' => [DeliverSheetsItemRowsJob::class]]);
            $this->assertInstanceOf(DeliverSheetsItemRowsJob::class, $job);
            $this->assertSame($delivery->id, $job->deliveryId);
            $this->assertSame(1, $payload['maxTries']);
        }

        DB::beginTransaction();
        DB::table('form_integrations')->where('id', $fixture->integration->id)->lockForUpdate()->first();
        $workers = $this->start(array_fill(0, 3, ['queue', []]));
        $this->assertBlocked($workers, 'form_integrations');
        DB::commit();
        foreach ($workers as $worker) {
            $this->assertSame(0, $this->workerResult($worker)['result']);
        }

        $this->assertSame('succeeded', $delivery->fresh()->state);
        $this->assertSame(1, $delivery->fresh()->attempts);
        $this->assertSame(1, $this->appendAttempts($fixture));
        $this->assertCount(3, $this->grid($fixture)['rows']);
        $this->assertSame(1, SheetsMetadataReservation::where('delivery_id', $delivery->id)->count());
        $this->assertSame(3, DB::table('test_sheets_worker_events')->whereIn('job_id', $jobIds)->where('event', 'JobProcessed')->count());
        $this->assertSame(3, DB::table('test_sheets_worker_events')
            ->whereIn('worker', array_map(fn ($id) => $this->workers[$id]['worker'], $workers))
            ->where('event', 'WorkerStopping')->count());
        $this->assertSame(0, DB::table('test_sheets_jobs')->whereIn('id', $jobIds)->count());
        $this->assertSame(0, DB::table('test_sheets_failed_jobs')->where('queue', $this->queue)->count());
    }

    public function test_killed_presend_worker_is_revoked_before_a_fresh_serialized_job_can_send(): void
    {
        $fixture = $this->fixture();
        $delivery = $fixture->delivery();
        $payload = $delivery->payload;
        $jobId = $this->dispatch($delivery);
        $worker = $this->start([['queue', ['transport' => 'pause-prepared']]])[0];
        $this->barrier($worker, 'prepared');
        $delivery->refresh();
        $token = $delivery->claim_token;
        $receipt = SheetsMetadataReservation::findOrFail($delivery->receipt_id);
        $this->assertSame('reserved', $receipt->state);
        $this->assertNull($receipt->sent_at);
        $this->assertSame(0, $this->appendAttempts($fixture));
        $this->kill($worker);
        $this->assertExpiredQueueMessageCannotSettle($jobId, $delivery, $token);

        $delivery->update(['claimed_at' => now()->subHour()]);
        $this->assertSame(0, $this->runOperation('sweep')['result']);
        $this->assertSame('rejected', $receipt->fresh()->state);
        $this->assertSame('pending', $delivery->fresh()->state);
        $this->assertSame($payload, $delivery->fresh()->payload);
        $this->assertFalse($delivery->fresh()->finish($token, Delivery::STATE_SUCCEEDED));

        $this->assertSame(0, $this->runOperation('queue')['result']);
        $this->assertSame('succeeded', $delivery->fresh()->state);
        $this->assertNotSame($receipt->id, $delivery->fresh()->receipt_id);
        $this->assertSame(2, $delivery->fresh()->attempts);
        $this->assertSame(1, $this->appendAttempts($fixture));
        $this->assertCount(3, $this->grid($fixture)['rows']);
    }

    public static function ambiguousOutcomes(): array
    {
        return [
            'remote commit before SIGKILL' => [true],
            'no observed remote commit before SIGKILL' => [false],
        ];
    }

    #[DataProvider('ambiguousOutcomes')]
    public function test_killed_sender_is_reconciled_read_only_and_absence_never_allows_reappend(bool $committed): void
    {
        $fixture = $this->fixture();
        $delivery = $fixture->delivery();
        $jobId = $this->dispatch($delivery);
        $worker = $this->start([['queue', ['transport' => $committed ? 'pause-after-commit' : 'pause-before-commit']]])[0];
        $this->barrier($worker, $committed ? 'after-commit' : 'before-commit');
        $delivery->refresh();
        $token = $delivery->claim_token;
        $receipt = SheetsMetadataReservation::findOrFail($delivery->receipt_id);
        $this->assertSame('sending', $receipt->state);
        $this->assertNotNull($receipt->sender_token);
        $this->assertNotNull($receipt->sent_at);
        $this->assertCount($committed ? 3 : 0, $this->grid($fixture)['rows']);
        $this->kill($worker);
        $this->assertExpiredQueueMessageCannotSettle($jobId, $delivery, $token);
        $delivery->update(['claimed_at' => now()->subHour()]);

        $this->assertSame(0, $this->runOperation('sweep')['result']);
        $this->assertSame('uncertain', $delivery->fresh()->state);
        $this->assertNull($delivery->fresh()->payload);
        $this->assertFalse($this->runOperation('requeue', ['delivery_id' => $delivery->id])['result']);
        $this->assertSame($committed, $this->runOperation('recheck', ['delivery_id' => $delivery->id])['result']);
        $this->assertSame($committed ? 'succeeded' : 'uncertain', $delivery->fresh()->state);

        $this->dispatch($delivery);
        $this->assertSame(0, $this->runOperation('queue')['result']);
        $this->assertSame(1, $this->appendAttempts($fixture));
        $this->assertCount($committed ? 3 : 0, $this->grid($fixture)['rows']);
        $this->assertSame(1, $delivery->fresh()->attempts);
        $this->assertSame($committed ? 'committed' : 'sending', $receipt->fresh()->state);
    }

    public function test_receipt_cleanup_while_the_original_worker_is_alive_does_not_reauthorize_it(): void
    {
        $this->runOperation('cleanup');
        $fixture = $this->fixture();
        $delivery = $fixture->delivery();
        $this->dispatch($delivery);
        $worker = $this->start([['queue', ['transport' => 'pause-after-commit-throw']]])[0];
        $this->barrier($worker, 'after-commit');
        $delivery->refresh();
        $token = $delivery->claim_token;
        $receipt = SheetsMetadataReservation::findOrFail($delivery->receipt_id);
        $sender = $receipt->sender_token;
        $hash = $receipt->request_hash;
        $this->assertTrue($this->workers[$worker]['process']->isRunning());

        $this->assertTrue($this->runOperation('recheck', ['delivery_id' => $delivery->id])['result']);
        $this->assertSame(1, $this->runOperation('cleanup')['result']);
        $this->assertSame('cleaned', $receipt->fresh()->state);
        $this->assertArrayNotHasKey($receipt->metadata_id, $this->grid($fixture)['metadata']);
        $this->assertNull($delivery->fresh()->claim_token);
        $this->assertTrue($this->workers[$worker]['process']->isRunning());
        $this->dispatch($delivery);
        $this->assertSame(0, $this->runOperation('queue')['result']);
        $this->assertTrue($this->workers[$worker]['process']->isRunning());
        $this->workers[$worker]['input']->write("continue\n");
        $this->assertSame(0, $this->workerResult($worker)['result']);

        $this->assertSame('succeeded', $delivery->fresh()->state);
        $this->assertSame('cleaned', $receipt->fresh()->state);
        $this->assertSame($sender, $receipt->fresh()->sender_token);
        $this->assertSame($hash, $receipt->fresh()->request_hash);
        $this->assertFalse($delivery->fresh()->finish($token, Delivery::STATE_UNCERTAIN));
        $this->assertNull($fixture->integration->fresh()->data->active_sender_receipt_id);
        $this->assertSame(1, $this->appendAttempts($fixture));
        $this->assertCount(3, $this->grid($fixture)['rows']);
    }

    public function test_envelope_three_waits_before_claim_and_real_workers_reuse_one_exact_drive_receipt(): void
    {
        [$fixture, $source] = $this->fixture(true);
        config(['google_drive.delivery_receipts_enabled' => false]);
        $answers = $fixture->answers() + ['invoice' => ['synthetic.pdf']];
        $submission = $fixture->form->submissions()->create(['status' => 'completed', 'data' => $answers]);
        [$delivery, $drive] = DB::transaction(function () use ($fixture, $source, $answers, $submission): array {
            $ids = app(DriveDeliveryRegistrar::class)->register($fixture->form, $answers, $submission->id, false, false);
            app(SheetsDeliveryRegistrar::class)->register($fixture->form, $answers, $submission->id, false, false);

            return [
                Delivery::where('form_submission_id', $submission->id)->firstOrFail(),
                DriveSubmissionDelivery::findOrFail($ids[$source->id]),
            ];
        });
        $policy = $delivery->payload['attachments'];
        $this->assertSame(3, $delivery->payload['version']);
        $this->assertSame($drive->id, $policy['delivery_id']);
        $this->dispatch($delivery);
        $this->assertSame(0, $this->runOperation('queue', ['drive_receipts' => false])['result']);
        $this->assertSame('sheets_drive_disabled', $delivery->fresh()->error_code);
        $this->assertSame(0, $delivery->fresh()->attempts);
        $this->assertNull($delivery->fresh()->claim_token);
        $this->assertNull($delivery->fresh()->receipt_id);
        $this->assertSame(0, $this->calls($fixture)->count());

        $this->assertSame(1, $this->runOperation('resume')['result']);
        $this->assertSame(0, $this->runOperation('queue')['result']);
        $this->assertSame('sheets_drive_waiting', $delivery->fresh()->error_code);
        $this->assertSame(0, $delivery->fresh()->attempts);
        $this->assertNull($delivery->fresh()->receipt_id);
        $this->assertSame(0, $this->calls($fixture)->count());

        foreach ($drive->files as $file) {
            Storage::disk($file->storage_disk)->put($file->storage_path, 'synthetic stored bytes');
        }
        app(Dispatcher::class)->dispatch((new DeliverDriveSubmissionJob($drive->id))->onQueue($this->queue));
        $result = $this->runOperation('drive-queue');
        $this->assertSame(0, $result['result']);
        $this->assertSame(1, $result['drive_uploads']);
        $this->assertSame(1, $result['drive_generated']);
        $this->assertSame('succeeded', $drive->fresh()->state);
        $this->assertSame(1, $this->runOperation('resume')['result']);
        $this->assertSame($policy, $delivery->fresh()->payload['attachments']);
        $this->assertSame(0, $this->runOperation('queue')['result']);
        $this->assertSame('succeeded', $delivery->fresh()->state);
        $this->assertSame(1, $delivery->fresh()->attempts);
        $this->assertSame(1, $this->appendAttempts($fixture));
        $this->assertCount(1, $this->grid($fixture)['rows']);
        $batch = json_decode($this->calls($fixture)->where('appends', true)->sole()->requests, true, 512, JSON_THROW_ON_ERROR);
        $this->assertStringContainsString($drive->files()->sole()->file_link, json_encode($batch, JSON_UNESCAPED_SLASHES));
        $this->assertSame(['synthetic.pdf'], $submission->fresh()->data['invoice']);
        $this->assertNull($delivery->fresh()->payload);
        $this->assertNull($delivery->fresh()->attachment_projection);
        $this->assertGreaterThan(0, DB::table('test_sheets_worker_events')->where('event', 'JobProcessed')
            ->where('job_class', DeliverDriveSubmissionJob::class)->count());
    }

    public function createUser(): User
    {
        return User::factory()->create(['email' => Str::uuid() . '@example.test']);
    }

    public function createUserWorkspace(User $user): Workspace
    {
        $workspace = Workspace::factory()->create();
        $workspace->users()->attach($user->id, ['role' => 'admin']);

        return $workspace;
    }

    public function createForm(User $user, Workspace $workspace, array $data): Form
    {
        return Form::factory()->forWorkspace($workspace)->createdBy($user)->create(['slug' => (string) Str::uuid()] + $data);
    }

    private function fixture(bool $drive = false): SheetsProtocolFixture|array
    {
        $fixture = new SheetsProtocolFixture($this, !$drive);
        $fixture->integration->provider->update(['access_token' => 'synthetic-access', 'refresh_token' => '']);
        $source = null;
        if ($drive) {
            $fixture->form->update(['properties' => [
                ...$fixture->form->properties,
                ['id' => 'invoice', 'name' => 'Synthetic upload', 'type' => 'files'],
            ]]);
            $fixture->integration->update(['data' => array_merge((array) $fixture->integration->data, [
                'row_mode' => 'submission', 'repeater_field_id' => null,
            ])]);
            $fixture->integration->setRelation('form', $fixture->form);
            $columns = (new Google($fixture->integration))->sheets()->currentColumns();
            $fixture->client->headers = array_column($columns, 'name');
            $fixture->client->columnCount = count($columns);
            $fixture->integration->update(['data' => array_merge((array) $fixture->integration->data, ['columns' => $columns])]);
            $source = FormIntegration::factory()->for($fixture->form)->for($fixture->integration->provider, 'provider')->create([
                'integration_id' => 'google_drive', 'status' => 'active',
                'data' => ['root_folder_name' => 'Synthetic PostgreSQL files'],
            ]);
            $fixture->integration->update(app(SheetsAttachmentLinks::class)->protectSave($fixture->form, [
                'integration_id' => 'google_sheets',
                'data' => array_merge((array) $fixture->integration->data, [
                    'attachment_link_mode' => 'drive_file', 'drive_integration_id' => $source->id,
                ]),
            ], $fixture->integration));
            app(SheetsReceiptWriter::class)->syncLayout($fixture->integration->fresh());
        }
        // Each test-owned virtual file gets its own identity before responses exist.
        $id = 'synthetic-pg-' . $fixture->integration->id;
        $fixture->integration->refresh()->update(['data' => array_merge((array) $fixture->integration->data, [
            'spreadsheet_id' => $id, 'url' => 'https://docs.google.com/spreadsheets/d/' . $id . '/edit',
        ])]);
        SheetsMetadataReservation::where('form_integration_id', $fixture->integration->id)->update(['spreadsheet_id' => $id]);
        $fixture->client->batches = [];
        $fixture->client->snapshotCount = 0;
        SheetsPostgresGrid::seed($fixture->integration, $fixture->client);
        SheetsPostgresHarness::bindTransport();

        return $drive ? [$fixture, $source] : $fixture;
    }

    private function dispatch(Delivery $delivery): int
    {
        return app(Dispatcher::class)->dispatch((new DeliverSheetsItemRowsJob($delivery->id))->onQueue($this->queue));
    }

    private function calls(SheetsProtocolFixture $fixture): \Illuminate\Database\Query\Builder
    {
        return DB::table('test_sheets_transport_calls')->where('integration_id', $fixture->integration->id);
    }

    private function appendAttempts(SheetsProtocolFixture $fixture): int
    {
        return $this->calls($fixture)->where('appends', true)->count();
    }

    private function grid(SheetsProtocolFixture $fixture): array
    {
        return json_decode(DB::table('test_sheets_grid')->where('integration_id', $fixture->integration->id)->value('state'), true, 512, JSON_THROW_ON_ERROR);
    }

    private function assertExpiredQueueMessageCannotSettle(int $jobId, Delivery $delivery, string $token): void
    {
        DB::table('test_sheets_jobs')->where('id', $jobId)->update(['reserved_at' => time() - 301]);
        $this->assertSame(0, $this->runOperation('queue')['result']);
        $this->assertSame('processing', $delivery->fresh()->state);
        $this->assertSame($token, $delivery->fresh()->claim_token);
        $failure = DB::table('test_sheets_worker_events')->where('job_id', $jobId)->where('event', 'JobFailed')->sole();
        $this->assertSame(MaxAttemptsExceededException::class, $failure->exception_class);
        $this->assertSame(2, $failure->attempts);
        $this->assertSame(1, DB::table('test_sheets_failed_jobs')->where('queue', $this->queue)->count());
    }

    private function start(array $operations): array
    {
        $ids = [];
        foreach ($operations as [$mode, $options]) {
            $input = new InputStream();
            $worker = bin2hex(random_bytes(8));
            $process = new Process([
                PHP_BINARY, '-d', 'memory_limit=-1', '-d', 'allow_url_fopen=1',
                '-d', 'disable_functions=' . SheetsPostgresHarness::DISABLED_NETWORK_FUNCTIONS,
                __DIR__ . '/sheets-queue-worker.php', $mode,
                json_encode($options + ['queue' => $this->queue, 'worker' => $worker], JSON_THROW_ON_ERROR),
            ], dirname(__DIR__, 2), timeout: 35);
            $process->setInput($input);
            $process->start();
            $id = count($this->workers);
            $ids[] = $id;
            $this->workers[$id] = ['process' => $process, 'input' => $input, 'worker' => $worker, 'pid' => null];
        }
        $this->until(function () use ($ids): bool {
            foreach ($ids as $id) {
                $message = $this->message($id, 'ready');
                if (!$message) {
                    $this->assertTrue($this->workers[$id]['process']->isRunning(), $this->workers[$id]['process']->getErrorOutput());
                    return false;
                }
                $this->workers[$id]['pid'] = $message['backend_pid'];
                $this->assertNotSame(getmypid(), $message['os_pid']);
                $this->assertNotSame((int) DB::scalar('SELECT pg_backend_pid()'), $message['backend_pid']);
            }
            return true;
        }, 'Independent queue processes did not reach their verified-database barriers.');
        $this->assertCount(count($ids), array_unique(array_map(fn ($id) => $this->workers[$id]['pid'], $ids)));
        foreach ($ids as $id) {
            $this->workers[$id]['input']->write("go\n");
        }

        return $ids;
    }

    private function runOperation(string $mode, array $input = []): array
    {
        return $this->workerResult($this->start([[$mode, $input]])[0]);
    }

    private function workerResult(int $id): array
    {
        $process = $this->workers[$id]['process'];
        $this->assertSame(0, $process->wait(), $process->getErrorOutput());
        $result = $this->message($id, 'result');
        $this->assertNotNull($result, $process->getOutput());
        $this->assertSame($this->workers[$id]['pid'], $result['backend_pid']);
        $this->assertSame(0, $result['http_attempts']);

        return $result;
    }

    private function message(int $id, string $type): ?array
    {
        $process = $this->workers[$id]['process'];
        $process->isRunning();
        $process->checkTimeout();
        foreach (explode("\n", trim($process->getOutput())) as $line) {
            $message = json_decode($line, true);
            if (is_array($message) && ($message['test'] ?? null) === $type) {
                return $message;
            }
        }

        return null;
    }

    private function barrier(int $id, string $phase): void
    {
        $this->until(fn () => ($this->message($id, 'barrier')['phase'] ?? null) === $phase, 'The real queue worker did not reach ' . $phase . '.');
        $this->assertTrue($this->workers[$id]['process']->isRunning());
        $this->assertSame(1, DB::table('test_sheets_worker_events')->where('worker', $this->workers[$id]['worker'])
            ->where('event', 'JobProcessing')->count());
    }

    private function kill(int $id): void
    {
        $process = $this->workers[$id]['process'];
        $pid = $process->getPid();
        $process->signal(SIGKILL);
        $this->until(fn () => !$process->isRunning(), 'The specifically owned worker did not terminate.');
        $this->assertTrue($process->hasBeenSignaled());
        $this->assertSame(SIGKILL, $process->getTermSignal());
        DB::table('test_sheets_worker_events')->insert([
            'worker' => $this->workers[$id]['worker'], 'event' => 'TestSIGKILL',
            'os_pid' => $pid, 'backend_pid' => $this->workers[$id]['pid'],
        ]);
    }

    private function assertBlocked(array $ids, string $table): void
    {
        $this->until(function () use ($ids, $table): bool {
            foreach ($ids as $id) {
                $this->workers[$id]['process']->isRunning();
            }
            DB::select('SELECT pg_stat_clear_snapshot()');
            $rows = DB::table('pg_stat_activity')->where('datname', getenv('FORMY_DRIVE_PG_DATABASE'))
                ->whereIn('pid', array_map(fn ($id) => $this->workers[$id]['pid'], $ids))
                ->selectRaw('wait_event_type, query, cardinality(pg_blocking_pids(pid)) AS blockers')->get();

            return $rows->count() === count($ids) && $rows->every(
                fn ($row) => $row->wait_event_type === 'Lock' && $row->blockers > 0 && str_contains($row->query, $table),
            );
        }, 'Expected simultaneous PostgreSQL claim/projection lock waits were not observed.');
        $this->addToAssertionCount(1);
    }

    private function until(callable $ready, string $message): void
    {
        $deadline = microtime(true) + 10;
        while (microtime(true) < $deadline) {
            if ($ready()) {
                return;
            }
            usleep(20000);
        }
        $this->fail($message);
    }
}
