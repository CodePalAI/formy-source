<?php

use App\Models\Forms\Form;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Models\Integration\DriveSubmissionFile;
use App\Service\Integrations\Drive\DriveDeliveryRecovery;
use App\Service\Integrations\Drive\DriveDeliveryRegistrar;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\DrivePostgresHarness;

require __DIR__ . '/../../vendor/autoload.php';

$app = null;
try {
    $app = DrivePostgresHarness::boot();
    $mode = $argv[1] ?? '';
    $input = json_decode($argv[2] ?? '{}', true, 512, JSON_THROW_ON_ERROR);
    if ($mode === 'migrate') {
        // This database was created empty by the guarded launcher. Never
        // migrate:fresh, reset an existing database, or seed development data.
        if (Artisan::call('migrate', ['--force' => true, '--no-interaction' => true]) !== 0) {
            throw new RuntimeException('Disposable database migration failed.');
        }
        echo json_encode(['migrations' => DB::table('migrations')->count()], JSON_THROW_ON_ERROR) . PHP_EOL;
    } else {
        $pid = (int) DB::scalar('SELECT pg_backend_pid()');
        echo json_encode(['ready' => $pid], JSON_THROW_ON_ERROR) . PHP_EOL;
        flush();
        stream_set_timeout(STDIN, 15);
        if (trim((string) fgets(STDIN)) !== 'go') {
            throw new RuntimeException('Concurrent worker barrier expired.');
        }

        $result = match ($mode) {
            'register' => app(DriveDeliveryRegistrar::class)->register(
                Form::findOrFail($input['form_id']),
                $input['answers'],
                $input['submission_id'],
                false,
                false,
            ),
            'claim' => DriveSubmissionDelivery::findOrFail($input['delivery_id'])->claim(),
            'finish' => DriveSubmissionDelivery::findOrFail($input['delivery_id'])->finish(
                $input['token'],
                DriveSubmissionDelivery::STATE_SUCCEEDED,
                ['delivered_at' => now()],
            ),
            'recover' => app(DriveDeliveryRecovery::class)->recover(20),
            'insert-delivery', 'insert-file' => (static function () use ($mode, $input): array {
                try {
                    DB::transaction(static function () use ($mode, $input): void {
                        $class = $mode === 'insert-delivery' ? DriveSubmissionDelivery::class : DriveSubmissionFile::class;
                        $class::create($input['attributes']);
                    });

                    return ['inserted' => true];
                } catch (QueryException $exception) {
                    if (($exception->errorInfo[0] ?? null) !== '23505') {
                        throw $exception;
                    }
                    $constraint = $mode === 'insert-delivery' ? 'drive_delivery_snapshot_unique' : 'drive_delivery_file_unique';

                    return [
                        'sqlstate' => '23505',
                        'expected_constraint' => str_contains($exception->getMessage(), $constraint),
                        'connection_usable' => (int) DB::scalar('SELECT 1') === 1,
                    ];
                }
            })(),
            default => throw new RuntimeException('Unknown database-only worker operation.'),
        };
        DrivePostgresHarness::assertNoExternalEffects();
        echo json_encode([
            'pid' => $pid,
            'result' => $result,
            'http_attempts' => DrivePostgresHarness::$httpAttempts,
            'fake_queue_jobs' => array_keys(Queue::pushedJobs()),
        ], JSON_THROW_ON_ERROR) . PHP_EOL;
    }
    DrivePostgresHarness::assertNoExternalEffects();
} catch (Throwable $exception) {
    fwrite(STDERR, 'Drive PostgreSQL worker failed: ' . $exception::class . PHP_EOL);
    exit(1);
} finally {
    if ($app) {
        DB::disconnect();
        $app->flush();
    }
}
