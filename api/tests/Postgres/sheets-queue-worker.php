<?php

use App\Models\Integration\SheetsSubmissionDelivery;
use App\Service\Integrations\Sheets\SheetsDeliveryResumer;
use App\Service\Integrations\Sheets\SheetsReceiptReconciler;
use Illuminate\Http\Client\Factory;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Psr\Http\Message\RequestInterface;
use Tests\Helpers\DriveDeliveryFake;
use Tests\Helpers\DrivePostgresHarness;
use Tests\Helpers\SheetsPostgresHarness;

require __DIR__ . '/../../vendor/autoload.php';

$app = null;
try {
    $mode = $argv[1] ?? '';
    $input = json_decode($argv[2] ?? '{}', true, 512, JSON_THROW_ON_ERROR);
    $app = SheetsPostgresHarness::boot($input);
    if ($mode === 'migrate') {
        if (Artisan::call('migrate', ['--force' => true, '--no-interaction' => true]) !== 0) {
            throw new RuntimeException('Disposable database migration failed.');
        }
        SheetsPostgresHarness::initializeTables();
        echo json_encode(['migrations' => DB::table('migrations')->count(), 'queue_driver' => 'database'], JSON_THROW_ON_ERROR) . PHP_EOL;
    } elseif ($mode === 'summary') {
        echo json_encode([
            'separate_php_processes' => DB::table('test_sheets_worker_events')->where('event', 'like', 'Verified:%')->count(),
            'laravel_queue_workers' => DB::table('test_sheets_worker_events')->whereIn('event', ['Verified:queue', 'Verified:drive-queue'])->count(),
            'worker_stops' => DB::table('test_sheets_worker_events')->where('event', 'WorkerStopping')->count(),
            'sigkill_terminations' => DB::table('test_sheets_worker_events')->where('event', 'TestSIGKILL')->count(),
            'processed_jobs' => DB::table('test_sheets_worker_events')->where('event', 'JobProcessed')->count(),
            'max_attempts_failures' => DB::table('test_sheets_worker_events')->where('event', 'JobFailed')
                ->where('exception_class', Illuminate\Queue\MaxAttemptsExceededException::class)->count(),
            'synthetic_append_attempts' => DB::table('test_sheets_transport_calls')->where('appends', true)->count(),
            'synthetic_committed_appends' => DB::table('test_sheets_transport_calls')->where('appends', true)->where('committed', true)->count(),
        ], JSON_THROW_ON_ERROR) . PHP_EOL;
    } else {
        $pid = (int) DB::scalar('SELECT pg_backend_pid()');
        DB::table('test_sheets_worker_events')->insert([
            'worker' => SheetsPostgresHarness::$worker, 'event' => 'Verified:' . $mode,
            'os_pid' => getmypid(), 'backend_pid' => $pid,
        ]);
        echo json_encode(['test' => 'ready', 'backend_pid' => $pid, 'os_pid' => getmypid()], JSON_THROW_ON_ERROR) . PHP_EOL;
        flush();
        stream_set_timeout(STDIN, 20);
        if (trim((string) fgets(STDIN)) !== 'go') {
            throw new RuntimeException('Worker startup barrier expired.');
        }
        $drive = null;
        if ($mode === 'drive-queue') {
            Http::swap(new Factory());
            Http::globalRequestMiddleware(static function (RequestInterface $request): RequestInterface {
                if ($request->getUri()->getScheme() !== 'https'
                    || $request->getUri()->getHost() !== 'www.googleapis.com'
                    || !in_array($request->getUri()->getPort(), [null, 443], true)
                    || $request->getUri()->getUserInfo() !== '') {
                    DrivePostgresHarness::$httpAttempts++;
                    throw new RuntimeException('Unexpected origin in the synthetic Drive transport.');
                }

                return $request;
            });
            $drive = (new DriveDeliveryFake())->install();
        }
        $result = match ($mode) {
            'queue', 'drive-queue' => Artisan::call('queue:work', [
                'connection' => 'database', '--queue' => $input['queue'],
                '--stop-when-empty' => true, '--max-jobs' => $mode === 'drive-queue' ? 20 : 1,
                '--max-time' => 25, '--sleep' => 0, '--tries' => 1, '--timeout' => 240,
                '--memory' => 512, '--force' => true, '--json' => true,
            ]),
            'sweep' => Artisan::call('sheets:recover-deliveries', ['--limit' => 20]),
            'resume' => app(SheetsDeliveryResumer::class)->resumeSelfHealing(),
            'recheck' => app(SheetsReceiptReconciler::class)->recheck(SheetsSubmissionDelivery::findOrFail($input['delivery_id'])),
            'cleanup' => app(SheetsReceiptReconciler::class)->cleanup(25),
            'requeue' => SheetsSubmissionDelivery::findOrFail($input['delivery_id'])->requeue(),
            default => throw new RuntimeException('Unknown bounded Sheets worker operation.'),
        };
        SheetsPostgresHarness::assertNoExternalEffects();
        echo json_encode([
            'test' => 'result', 'backend_pid' => $pid, 'result' => $result,
            'drive_uploads' => count($drive?->uploads ?? []),
            'drive_generated' => count($drive?->generated ?? []),
            'http_attempts' => DrivePostgresHarness::$httpAttempts,
        ], JSON_THROW_ON_ERROR) . PHP_EOL;
    }
    SheetsPostgresHarness::assertNoExternalEffects();
} catch (Throwable $error) {
    fwrite(STDERR, 'Sheets PostgreSQL worker failed: ' . $error::class . PHP_EOL);
    exit(1);
} finally {
    if ($app) {
        DB::disconnect('sheets-pg-remote');
        DB::disconnect();
        $app->flush();
    }
}
