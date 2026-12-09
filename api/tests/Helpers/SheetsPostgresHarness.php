<?php

namespace Tests\Helpers;

use App\Integrations\Google\Sheets\SheetsMetadataClient;
use App\Jobs\Integrations\DeliverDriveSubmissionJob;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Models\Integration\FormIntegration;
use App\Service\Integrations\Sheets\SheetsReceiptWriter;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Application;
use Illuminate\Queue\DatabaseQueue;
use Illuminate\Queue\Events\JobExceptionOccurred;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Events\JobProcessed;
use Illuminate\Queue\Events\JobProcessing;
use Illuminate\Queue\Events\WorkerStopping;
use Illuminate\Queue\Jobs\DatabaseJob;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

final class SheetsPostgresHarness
{
    public const DISABLED_NETWORK_FUNCTIONS = 'curl_exec,curl_multi_exec,fsockopen,pfsockopen,stream_socket_client,stream_socket_sendto,socket_create,socket_connect,socket_send,socket_sendto,socket_write';

    public static string $mode = 'normal';
    public static string $worker = 'coordinator';

    public static function boot(array $options = []): Application
    {
        foreach (explode(',', self::DISABLED_NETWORK_FUNCTIONS) as $function) {
            if (function_exists($function)) {
                throw new RuntimeException('Use the guarded Sheets launcher with native network transports disabled.');
            }
        }
        // Guzzle can construct its stream handler, but cannot open a URL.
        // PDO/libpq still reaches only the independently verified loopback DB.
        foreach (['http', 'https', 'ftp', 'ftps'] as $wrapper) {
            if (in_array($wrapper, stream_get_wrappers(), true) && !stream_wrapper_unregister($wrapper)) {
                throw new RuntimeException('Could not disable an external URL stream wrapper.');
            }
        }
        $app = DrivePostgresHarness::boot();
        Notification::fake();
        self::$mode = $options['transport'] ?? 'normal';
        self::$worker = $options['worker'] ?? 'coordinator';
        if (!in_array(self::$mode, ['normal', 'pause-prepared', 'pause-before-commit', 'pause-after-commit', 'pause-after-commit-throw'], true)) {
            throw new RuntimeException('Unknown synthetic transport barrier.');
        }
        $queue = $options['queue'] ?? 'sheets-pg-' . substr(hash('sha256', getenv('FORMY_DRIVE_PG_MARKER')), 0, 32);
        if (!preg_match('/^sheets-pg-[a-f0-9]{32}$/D', $queue)) {
            throw new RuntimeException('Refusing a queue outside this synthetic test namespace.');
        }
        config([
            'queue.default' => 'database',
            'queue.connections.database.table' => 'test_sheets_jobs',
            'queue.connections.database.queue' => $queue,
            'queue.connections.database.retry_after' => 300,
            'queue.failed.driver' => 'database-uuids',
            'queue.failed.database' => 'pgsql',
            'queue.failed.table' => 'test_sheets_failed_jobs',
            'database.connections.sheets-pg-remote' => config('database.connections.pgsql'),
            'formy.sheets_item_rows.delivery_suspended' => false,
            'sheets.receipts_enabled' => true,
            'sheets.compatible_workers' => true,
            'sheets.column_removal_enabled' => true,
            'sheets.drive_links_enabled' => true,
            'google_drive.delivery_receipts_enabled' => $options['drive_receipts'] ?? true,
            'filesystems.default' => 'sheets-pg-tests',
            'filesystems.disks.sheets-pg-tests' => [
                'driver' => 'local',
                'root' => dirname(getenv('APP_CONFIG_CACHE')) . '/storage',
                'throw' => true,
            ],
        ]);
        // Providers booted under the original harness's fakes. Restore only
        // Laravel's actual queue manager, never notifications or model events.
        foreach (['queue', 'queue.connection', 'queue.worker', 'queue.failer'] as $binding) {
            $app->forgetInstance($binding);
        }
        Queue::clearResolvedInstance('queue');
        if (!(Queue::connection() instanceof DatabaseQueue)) {
            throw new RuntimeException('The worker check requires the real Laravel database queue.');
        }
        self::bindTransport();
        $events = [JobProcessing::class, JobProcessed::class, JobExceptionOccurred::class, JobFailed::class, WorkerStopping::class];
        Event::getFacadeRoot()->except($events);
        foreach ($events as $event) {
            Event::listen($event, static function ($event): void {
                $job = $event->job ?? null;
                $payload = $job?->payload() ?? [];
                if ($job && (!(($job) instanceof DatabaseJob)
                    || !in_array($payload['data']['commandName'] ?? null, [
                        DeliverSheetsItemRowsJob::class, DeliverDriveSubmissionJob::class,
                    ], true))) {
                    throw new RuntimeException('An unexpected job reached the synthetic worker.');
                }
                DB::table('test_sheets_worker_events')->insert([
                    'worker' => self::$worker,
                    'event' => class_basename($event),
                    'os_pid' => getmypid(),
                    'backend_pid' => DB::scalar('SELECT pg_backend_pid()'),
                    'job_id' => $job?->getJobId(),
                    'job_class' => $payload['data']['commandName'] ?? null,
                    'command_hash' => isset($payload['data']['command']) ? hash('sha256', $payload['data']['command']) : null,
                    'attempts' => $job?->attempts(),
                    'exception_class' => isset($event->exception) ? $event->exception::class : null,
                ]);
            });
        }

        return $app;
    }

    public static function bindTransport(): void
    {
        app()->instance(SheetsReceiptWriter::class, new class () extends SheetsReceiptWriter {
            public function client(FormIntegration $integration): SheetsMetadataClient
            {
                return new SheetsPostgresGrid($integration);
            }
        });
    }

    public static function initializeTables(): void
    {
        DrivePostgresHarness::verifyDatabase();
        Schema::create('test_sheets_jobs', function (Blueprint $table): void {
            $table->bigIncrements('id');
            $table->string('queue')->index();
            $table->longText('payload');
            $table->unsignedTinyInteger('attempts');
            $table->unsignedInteger('reserved_at')->nullable();
            $table->unsignedInteger('available_at');
            $table->unsignedInteger('created_at');
        });
        Schema::create('test_sheets_failed_jobs', function (Blueprint $table): void {
            $table->bigIncrements('id');
            $table->string('uuid')->unique();
            $table->text('connection');
            $table->text('queue');
            $table->longText('payload');
            $table->longText('exception');
            $table->timestamp('failed_at')->useCurrent();
        });
        Schema::create('test_sheets_worker_events', function (Blueprint $table): void {
            $table->bigIncrements('id');
            $table->string('worker');
            $table->string('event');
            $table->integer('os_pid');
            $table->integer('backend_pid');
            $table->bigInteger('job_id')->nullable();
            $table->string('job_class')->nullable();
            $table->string('command_hash')->nullable();
            $table->integer('attempts')->nullable();
            $table->string('exception_class')->nullable();
        });
        Schema::create('test_sheets_grid', function (Blueprint $table): void {
            $table->bigInteger('integration_id')->primary();
            $table->jsonb('state');
        });
        Schema::create('test_sheets_transport_calls', function (Blueprint $table): void {
            $table->bigIncrements('id');
            $table->bigInteger('integration_id');
            $table->string('worker');
            $table->string('operation');
            $table->boolean('appends')->default(false);
            $table->boolean('committed')->default(false);
            $table->jsonb('requests')->nullable();
        });
    }

    public static function barrier(string $phase): void
    {
        echo json_encode(['test' => 'barrier', 'phase' => $phase], JSON_THROW_ON_ERROR) . PHP_EOL;
        flush();
        stream_set_timeout(STDIN, 20);
        if (trim((string) fgets(STDIN)) !== 'continue') {
            throw new RuntimeException('Synthetic transport barrier expired.');
        }
    }

    public static function assertNoExternalEffects(): void
    {
        DrivePostgresHarness::assertNoExternalEffects();
        foreach (['http', 'https', 'ftp', 'ftps'] as $wrapper) {
            if (in_array($wrapper, stream_get_wrappers(), true)) {
                throw new RuntimeException('An external URL transport was re-enabled.');
            }
        }
    }
}
