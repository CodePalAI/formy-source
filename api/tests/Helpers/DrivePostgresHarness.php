<?php

namespace Tests\Helpers;

use Illuminate\Contracts\Console\Kernel;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\RegisterProviders;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use PDO;
use RuntimeException;

final class DrivePostgresHarness
{
    public static int $httpAttempts = 0;

    public static function boot(): Application
    {
        self::verifyDatabase();

        $app = require __DIR__ . '/../../bootstrap/app.php';
        // Block external effects before providers boot; let providers install
        // real listeners before the fixture's event fake replaces dispatch.
        $app->afterBootstrapping(RegisterProviders::class, static function (): void {
            self::$httpAttempts = 0;
            Http::preventStrayRequests();
            Http::fake(static function (): never {
                self::$httpAttempts++;
                throw new RuntimeException('HTTP is forbidden in the Drive PostgreSQL check.');
            });
            Mail::fake();
            Queue::fake();
        });
        $app->make(Kernel::class)->bootstrap();
        Event::fake();

        if (DB::connection()->getDriverName() !== 'pgsql'
            || DB::connection()->getDatabaseName() !== getenv('FORMY_DRIVE_PG_DATABASE')
            || DB::connection()->getConfig('host') !== '127.0.0.1'
            || (string) DB::connection()->getConfig('port') !== getenv('DB_PORT')) {
            throw new RuntimeException('The application did not select the disposable PostgreSQL database.');
        }
        DB::statement("SET lock_timeout = '10s'");
        DB::statement("SET statement_timeout = '15s'");
        DB::statement("SET idle_in_transaction_session_timeout = '30s'");
        config([
            'google_drive.enabled' => true,
            'google_drive.delivery_receipts_enabled' => true,
            'google_drive.delivery_max_retries' => 3,
            'google_drive.delivery_retry_seconds' => [60, 300, 1800],
        ]);

        return $app;
    }

    /** Guard before Laravel boot or any schema/data write. No RefreshDatabase is used. */
    public static function verifyDatabase(): void
    {
        $name = getenv('FORMY_DRIVE_PG_DATABASE');
        if (PHP_VERSION_ID < 80300 || PHP_VERSION_ID >= 80400
            || !is_string($name) || !preg_match('/^formy_drive_test_(\d+)_([a-f0-9]{20})$/D', $name, $match)
            || getenv('DB_DATABASE') !== $name
            || getenv('DB_CONNECTION') !== 'pgsql'
            || getenv('DB_HOST') !== '127.0.0.1'
            || !ctype_digit((string) getenv('DB_PORT'))
            || getenv('DATABASE_URL') !== '' || getenv('DB_URL') !== ''
            || getenv('APP_ENV') !== 'local'
            || !getenv('FORMY_DRIVE_PG_MARKER') || !ctype_digit((string) getenv('FORMY_DRIVE_PG_OID'))) {
            throw new RuntimeException('Use scripts/test-drive-postgres.php to create and mark a new test-only database.');
        }
        $root = realpath(__DIR__ . '/../../..');
        $runtime = $root . '/.e2e/drive-postgres/' . $match[2];
        if (getenv('APP_BASE_PATH') !== $root . '/api' || !is_dir($runtime) || is_link($runtime)) {
            throw new RuntimeException('The PostgreSQL harness must use its current-checkout runtime directory.');
        }
        foreach (['CONFIG', 'EVENTS', 'PACKAGES', 'SERVICES', 'ROUTES'] as $cache) {
            $path = $runtime . '/' . strtolower($cache) . '.php';
            if (getenv('APP_' . $cache . '_CACHE') !== $path || is_link($path)) {
                throw new RuntimeException('Refusing shared or foreign application caches for the PostgreSQL check.');
            }
        }

        try {
            $pdo = new PDO(
                'pgsql:host=127.0.0.1;port=' . getenv('DB_PORT') . ';dbname=' . $name . ';connect_timeout=5',
                getenv('DB_USERNAME'),
                getenv('DB_PASSWORD'),
                [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION],
            );
            $row = $pdo->query("SELECT oid, datname, pg_get_userbyid(datdba) AS owner,
                shobj_description(oid, 'pg_database') AS marker
                FROM pg_database WHERE datname = current_database()")->fetch(PDO::FETCH_ASSOC);
        } catch (\Throwable) {
            // Do not print a DSN or credentials when connection validation fails.
            throw new RuntimeException('Cannot validate the disposable PostgreSQL connection.');
        }

        if (!$row || $row['datname'] !== $name
            || (string) $row['oid'] !== getenv('FORMY_DRIVE_PG_OID')
            || $row['owner'] !== getenv('DB_USERNAME')
            || !hash_equals(getenv('FORMY_DRIVE_PG_MARKER'), (string) $row['marker'])) {
            throw new RuntimeException('The database name, OID, owner or run marker does not match this test run.');
        }
    }

    public static function assertNoExternalEffects(): void
    {
        if (self::$httpAttempts !== 0) {
            throw new RuntimeException('An HTTP request was attempted during the database-only check.');
        }
        Mail::assertNothingOutgoing();
    }
}
