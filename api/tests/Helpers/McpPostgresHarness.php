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

final class McpPostgresHarness
{
    public static function boot(bool $fakeEvents = true): Application
    {
        $app = self::application();
        $app->afterBootstrapping(RegisterProviders::class, static function (): void {
            Http::preventStrayRequests();
            Http::fake(static fn () => throw new RuntimeException('No external HTTP in MCP database qualification.'));
            Mail::fake();
            Queue::fake();
        });
        $app->make(Kernel::class)->bootstrap();
        if ($fakeEvents) {
            Event::fake();
        }
        self::assertConnection();
        McpOAuth::configure();

        return $app;
    }

    public static function application(): Application
    {
        $database = getenv('MCP_TEST_PG_DATABASE');
        $root = realpath(__DIR__.'/../../..');
        if (PHP_VERSION_ID < 80300 || PHP_VERSION_ID >= 80400 || getenv('APP_ENV') !== 'local'
            || ! is_string($database) || ! preg_match('/^formy_mcp_test_([a-f0-9]{20})$/D', $database, $match)
            || getenv('DB_DATABASE') !== $database || getenv('DB_CONNECTION') !== 'pgsql'
            || getenv('DB_HOST') !== '127.0.0.1' || getenv('DATABASE_URL') !== '' || getenv('DB_URL') !== ''
            || getenv('DB_USERNAME') !== 'mcp_tests' || ! ctype_digit((string) getenv('DB_PORT'))
            || getenv('APP_BASE_PATH') !== $root.'/api') {
            throw new RuntimeException('Use scripts/test-mcp-oauth-postgres.php and its disposable database.');
        }
        $runtime = $root.'/.e2e/mcp-postgres/'.$match[1];
        if (! is_dir($runtime) || is_link($runtime)) {
            throw new RuntimeException('Missing isolated MCP test runtime.');
        }
        foreach (['CONFIG', 'EVENTS', 'PACKAGES', 'SERVICES', 'ROUTES'] as $cache) {
            if (getenv('APP_'.$cache.'_CACHE') !== $runtime.'/'.strtolower($cache).'.php') {
                throw new RuntimeException('Refusing shared application caches.');
            }
        }
        $pdo = new PDO(
            'pgsql:host=127.0.0.1;port='.getenv('DB_PORT').';dbname='.$database.';connect_timeout=5',
            getenv('DB_USERNAME'),
            getenv('DB_PASSWORD'),
            [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION],
        );
        $row = $pdo->query("SELECT oid, datname, pg_get_userbyid(datdba) AS owner,
            shobj_description(oid, 'pg_database') AS marker FROM pg_database WHERE datname = current_database()")
            ->fetch(PDO::FETCH_ASSOC);
        if (! $row || $row['datname'] !== $database || $row['owner'] !== 'mcp_tests'
            || (string) $row['oid'] !== getenv('MCP_TEST_PG_OID')
            || ! hash_equals('formy-mcp:'.$match[1].':'.hash('sha256', $root), (string) $row['marker'])) {
            throw new RuntimeException('Disposable database identity does not match this checkout and run.');
        }
        $pdo = null;

        return require $root.'/api/bootstrap/app.php';
    }

    public static function assertConnection(): void
    {
        if (config('logging.default') !== 'null') {
            throw new RuntimeException('Disposable qualification requires the explicit null logging channel.');
        }
        if (DB::connection()->getDriverName() !== 'pgsql' || DB::connection()->getDatabaseName() !== getenv('MCP_TEST_PG_DATABASE')
            || DB::connection()->getConfig('host') !== '127.0.0.1'
            || (string) DB::connection()->getConfig('port') !== getenv('DB_PORT')) {
            throw new RuntimeException('The application did not use the verified PostgreSQL database.');
        }
        if (DB::selectOne("SELECT current_setting('TimeZone') AS zone")->zone !== 'UTC') {
            throw new RuntimeException('The application PostgreSQL session must use the canonical UTC clock.');
        }
        DB::statement("SET lock_timeout = '10s'");
        DB::statement("SET statement_timeout = '20s'");
        DB::statement("SET idle_in_transaction_session_timeout = '30s'");
    }
}
