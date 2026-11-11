<?php

namespace Tests\Postgres;

use App\Jobs\Integrations\DeliverDriveSubmissionJob;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\DriveSubmissionDelivery as Delivery;
use App\Models\Integration\DriveSubmissionFile as DeliveryFile;
use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Integrations\Drive\DriveDeliveryRecovery;
use App\Service\Integrations\Drive\DriveDeliveryRegistrar;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\HandleExceptions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Process\InputStream;
use Symfony\Component\Process\Process;
use Tests\Helpers\DrivePostgresHarness;

class DriveConcurrencyTest extends TestCase
{
    private Application $app;
    private array $workers = [];

    protected function setUp(): void
    {
        parent::setUp();
        if (!getenv('FORMY_DRIVE_PG_DATABASE')) {
            $this->markTestSkipped('Run the guarded scripts/test-drive-postgres.php launcher.');
        }
        $this->app = DrivePostgresHarness::boot();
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
                DrivePostgresHarness::assertNoExternalEffects();
                DB::disconnect();
                $this->app->flush();
                HandleExceptions::flushState($this);
            }
        } finally {
            parent::tearDown();
        }
    }

    public function test_concurrent_registration_preserves_snapshot_identity_and_file_deduplication(): void
    {
        [$form, $integration, $submission, $answers] = $this->fixture();
        DB::beginTransaction();
        DB::table('form_submissions')->where('id', $submission->id)->lockForUpdate()->first();
        $workers = $this->startWorkers(array_fill(0, 3, ['register', [
            'form_id' => $form->id, 'submission_id' => $submission->id, 'answers' => $answers,
        ]]));
        $this->assertBlocked($workers, 'form_submissions');
        DB::commit();
        $results = $this->results($workers);

        $ids = array_map(fn ($result) => $result['result'][$integration->id], $results);
        $this->assertCount(1, array_unique($ids));
        $this->assertSame(1, Delivery::where('form_submission_id', $submission->id)->count());
        $delivery = Delivery::findOrFail($ids[0]);
        $this->assertSame(1, $delivery->files()->count());
        $this->assertSame([0, 1], $delivery->manifest[0]['source_indexes']);

        $changed = ['invoice' => ['same-stored-upload.pdf'], 'department' => 'Edited'];
        $reordered = ['department' => 'Original', 'invoice' => $answers['invoice'], 'submission_id' => $submission->id];
        DB::beginTransaction();
        DB::table('form_submissions')->where('id', $submission->id)->lockForUpdate()->first();
        $workers = $this->startWorkers([
            ['register', ['form_id' => $form->id, 'submission_id' => $submission->id, 'answers' => $reordered]],
            ['register', ['form_id' => $form->id, 'submission_id' => $submission->id, 'answers' => $changed]],
        ]);
        $this->assertBlocked($workers, 'form_submissions');
        DB::commit();
        $results = $this->results($workers);
        $this->assertSame($delivery->id, $results[0]['result'][$integration->id]);
        $this->assertNotSame($delivery->id, $results[1]['result'][$integration->id]);
        $this->assertSame(2, Delivery::where('form_submission_id', $submission->id)->count());
        $this->assertSame('Original', $delivery->fresh()->payload['answers']['department']);
        $this->assertSame($delivery->id, app(DriveDeliveryRegistrar::class)->findForSnapshot(
            $form,
            $answers,
            $submission->id,
            $integration->id,
        )?->id);
    }

    public function test_unique_constraints_reject_competing_uncommitted_delivery_and_file_inserts(): void
    {
        [$form, $integration, $submission, $answers] = $this->fixture();
        $delivery = $this->register($form, $integration, $submission, $answers);
        $attributes = $delivery->attributesToArray();
        unset($attributes['id']);
        $attributes['source_hash'] = hash('sha256', 'synthetic concurrent unique-key proof');
        $attributes['payload'] = $delivery->payload;
        $attributes['settings'] = $delivery->settings;
        $attributes['manifest'] = $delivery->manifest;
        $attributes['account_hash'] = $delivery->account_hash;

        DB::beginTransaction();
        $inserted = Delivery::create($attributes);
        $workers = $this->startWorkers(array_fill(0, 2, ['insert-delivery', ['attributes' => $attributes]]));
        $this->assertBlocked($workers, 'drive_submission_deliveries');
        DB::commit();
        foreach ($this->results($workers) as $result) {
            $this->assertSame(['sqlstate' => '23505', 'expected_constraint' => true, 'connection_usable' => true], $result['result']);
        }
        $this->assertSame(1, Delivery::where('source_hash', $attributes['source_hash'])->count());

        $file = $delivery->files()->sole()->attributesToArray();
        unset($file['id']);
        $file += [
            'storage_disk' => 'local',
            'storage_path' => 'forms/' . $form->id . '/submissions/same-stored-upload.pdf',
        ];
        $file['drive_submission_delivery_id'] = $inserted->id;
        $file['identity_marker'] = (string) Str::uuid();
        DB::beginTransaction();
        DeliveryFile::create($file);
        $file['identity_marker'] = (string) Str::uuid();
        $workers = $this->startWorkers(array_fill(0, 2, ['insert-file', ['attributes' => $file]]));
        $this->assertBlocked($workers, 'drive_submission_files');
        DB::commit();
        foreach ($this->results($workers) as $result) {
            $this->assertSame(['sqlstate' => '23505', 'expected_constraint' => true, 'connection_usable' => true], $result['result']);
        }
        $this->assertSame(1, $inserted->files()->count());
    }

    public function test_only_one_of_three_concurrent_claims_wins(): void
    {
        $delivery = $this->registeredFixture();
        $token = $this->claimRace($delivery);
        $this->assertSame($token, $delivery->fresh()->claim_token);
        $this->assertSame(1, $delivery->fresh()->attempts);
        $this->assertTrue($delivery->fresh()->lease_expires_at->isFuture());
    }

    public function test_recovery_has_one_owner_and_stale_completion_cannot_overwrite_a_new_claim(): void
    {
        $delivery = $this->registeredFixture();
        $oldToken = $delivery->claim();
        $live = $this->results($this->startWorkers([['recover', []]]))[0]['result'];
        $this->assertSame(0, $live['expired']);
        $this->assertSame($oldToken, $delivery->fresh()->claim_token);
        $delivery->update(['lease_expires_at' => now()->subSecond()]);

        DB::beginTransaction();
        $this->lockDelivery($delivery);
        $workers = $this->startWorkers(array_fill(0, 2, ['recover', []]));
        $this->assertBlocked($workers, 'drive_submission_deliveries');
        DB::commit();
        $results = $this->results($workers);
        $expired = array_column(array_column($results, 'result'), 'expired');
        sort($expired);
        $this->assertSame([0, 1], $expired);
        $this->assertSame(1, $delivery->fresh()->retry_count);
        $this->assertSame(Delivery::STATE_UNCERTAIN, $delivery->fresh()->state);
        $this->assertNull($delivery->fresh()->claim_token);

        $delivery->update(['next_attempt_at' => now()->subSecond()]);
        $newToken = $this->claimRace($delivery);
        $this->assertNotSame($oldToken, $newToken);
        DB::beginTransaction();
        $this->lockDelivery($delivery);
        $workers = $this->startWorkers([
            ['finish', ['delivery_id' => $delivery->id, 'token' => $oldToken]],
            ['finish', ['delivery_id' => $delivery->id, 'token' => $newToken]],
        ]);
        // The stale UPDATE is rejected immediately; only the current token
        // reaches the locked row. Both execute in separate PostgreSQL sessions.
        $this->assertBlocked([$workers[1]], 'drive_submission_deliveries');
        DB::commit();
        $results = $this->results($workers);
        $this->assertFalse($results[0]['result']);
        $this->assertTrue($results[1]['result']);
        $this->assertSame(Delivery::STATE_SUCCEEDED, $delivery->fresh()->state);
        $this->assertSame(2, $delivery->fresh()->attempts);
        $this->assertNull($delivery->fresh()->claim_token);
    }

    public function test_a_stale_recovery_read_cannot_revoke_an_intervening_new_owner(): void
    {
        $delivery = $this->registeredFixture();
        $oldToken = $delivery->claim();
        $delivery->update(['lease_expires_at' => now()->subSecond()]);
        DB::beginTransaction();
        $this->lockDelivery($delivery);
        $workers = $this->startWorkers([['recover', []]]);
        $this->assertBlocked($workers, 'drive_submission_deliveries');

        // The child has read the expired token and is waiting to UPDATE it.
        // Recover and re-claim in this transaction before allowing its stale
        // conditional UPDATE to run.
        $this->assertSame(1, app(DriveDeliveryRecovery::class)->recover(20)['expired']);
        $delivery->refresh()->update(['next_attempt_at' => now()->subSecond()]);
        $newToken = $delivery->fresh()->claim();
        $this->assertNotNull($newToken);
        DB::commit();

        $this->assertSame(0, $this->results($workers)[0]['result']['expired']);
        $this->assertSame($newToken, $delivery->fresh()->claim_token);
        $this->assertSame(Delivery::STATE_PROCESSING, $delivery->fresh()->state);
        $this->assertTrue($delivery->fresh()->lease_expires_at->isFuture());
        $this->assertFalse($delivery->fresh()->finish($oldToken, Delivery::STATE_SUCCEEDED));
        $this->assertTrue($delivery->fresh()->finish($newToken, Delivery::STATE_SUCCEEDED));
    }

    private function fixture(): array
    {
        $user = User::factory()->create();
        $workspace = Workspace::factory()->create();
        $workspace->users()->attach($user->id, ['role' => 'admin']);
        $form = Form::factory()->forWorkspace($workspace)->createdBy($user)->withProperties([
            ['id' => 'invoice', 'name' => 'Synthetic invoice', 'type' => 'files'],
            ['id' => 'department', 'name' => 'Department', 'type' => 'text'],
        ])->create(['slug' => (string) Str::uuid()]);
        $provider = OAuthProvider::factory()->for($user)->create([
            'access_token' => '', 'refresh_token' => '', 'provider_user_id' => (string) Str::uuid(),
        ]);
        $integration = FormIntegration::factory()->for($form)->for($provider, 'provider')->create([
            'integration_id' => 'google_drive',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => ['root_folder_name' => 'DB-only synthetic folder'],
        ]);
        $answers = ['invoice' => ['same-stored-upload.pdf', 'same-stored-upload.pdf'], 'department' => 'Original'];
        $submission = $form->submissions()->create(['status' => FormSubmission::STATUS_COMPLETED, 'data' => $answers]);

        return [$form, $integration, $submission, $answers];
    }

    private function register(Form $form, FormIntegration $integration, FormSubmission $submission, array $answers): Delivery
    {
        $ids = app(DriveDeliveryRegistrar::class)->register($form, $answers, $submission->id, false, false);

        return Delivery::findOrFail($ids[$integration->id]);
    }

    private function registeredFixture(): Delivery
    {
        return $this->register(...$this->fixture());
    }

    private function lockDelivery(Delivery $delivery): void
    {
        DB::table('drive_submission_deliveries')->where('id', $delivery->id)->lockForUpdate()->first();
    }

    private function claimRace(Delivery $delivery): string
    {
        DB::beginTransaction();
        $this->lockDelivery($delivery);
        $workers = $this->startWorkers(array_fill(0, 3, ['claim', ['delivery_id' => $delivery->id]]));
        $this->assertBlocked($workers, 'drive_submission_deliveries');
        DB::commit();
        $tokens = array_values(array_filter(array_column($this->results($workers), 'result')));
        $this->assertCount(1, $tokens);

        return $tokens[0];
    }

    private function startWorkers(array $operations): array
    {
        $ids = [];
        foreach ($operations as [$mode, $input]) {
            $stream = new InputStream();
            $process = new Process([
                PHP_BINARY, '-d', 'memory_limit=-1', __DIR__ . '/drive-concurrency-worker.php',
                $mode, json_encode($input, JSON_THROW_ON_ERROR),
            ], dirname(__DIR__, 2), timeout: 25);
            $process->setInput($stream);
            $process->start();
            $id = count($this->workers);
            $ids[] = $id;
            $this->workers[$id] = ['process' => $process, 'input' => $stream, 'pid' => null];
        }
        $this->until(function () use ($ids): bool {
            foreach ($ids as $id) {
                $process = $this->workers[$id]['process'];
                $process->isRunning();
                $lines = explode("\n", trim($process->getOutput()));
                $first = json_decode($lines[0] ?? '', true);
                if (!isset($first['ready'])) {
                    $this->assertTrue($process->isRunning(), 'Worker failed before its barrier: ' . $process->getErrorOutput());
                    return false;
                }
                $this->workers[$id]['pid'] = $first['ready'];
            }
            return true;
        }, 'Workers did not reach their independent database-session barriers.');
        $this->assertCount(count($ids), array_unique(array_map(fn ($id) => $this->workers[$id]['pid'], $ids)));
        foreach ($ids as $id) {
            $this->workers[$id]['input']->write("go\n");
            $this->workers[$id]['input']->close();
            $this->workers[$id]['process']->isRunning();
        }

        return $ids;
    }

    private function assertBlocked(array $ids, string $table): void
    {
        $this->until(function () use ($ids, $table): bool {
            foreach ($ids as $id) {
                $this->workers[$id]['process']->isRunning();
            }
            $pids = array_map(fn ($id) => $this->workers[$id]['pid'], $ids);
            DB::select('SELECT pg_stat_clear_snapshot()');
            $rows = DB::table('pg_stat_activity')->where('datname', getenv('FORMY_DRIVE_PG_DATABASE'))->whereIn('pid', $pids)
                ->selectRaw('pid, wait_event_type, query, cardinality(pg_blocking_pids(pid)) AS blockers')->get();

            return $rows->count() === count($pids) && $rows->every(
                fn ($row) => $row->wait_event_type === 'Lock' && $row->blockers > 0 && str_contains($row->query, $table),
            );
        }, 'Expected overlapping PostgreSQL row/index lock waits were not observed.');
        $this->addToAssertionCount(1);
    }

    private function results(array $ids): array
    {
        $results = [];
        foreach ($ids as $id) {
            $process = $this->workers[$id]['process'];
            $this->assertSame(0, $process->wait(), $process->getErrorOutput());
            $lines = explode("\n", trim($process->getOutput()));
            $result = json_decode(end($lines), true, 512, JSON_THROW_ON_ERROR);
            $this->assertSame($this->workers[$id]['pid'], $result['pid']);
            $this->assertSame(0, $result['http_attempts']);
            $this->assertSame([], array_values(array_diff($result['fake_queue_jobs'], [DeliverDriveSubmissionJob::class])));
            $results[] = $result;
        }

        return $results;
    }

    private function until(callable $ready, string $message): void
    {
        $deadline = microtime(true) + 8;
        while (microtime(true) < $deadline) {
            if ($ready()) {
                return;
            }
            usleep(20000);
        }
        $this->fail($message);
    }
}
