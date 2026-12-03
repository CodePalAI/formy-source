<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;

abstract class FormRevisionPostgresTestCase extends TestCase
{
    use CreatesApplication;
    use TestHelpers;

    protected \Illuminate\Contracts\Queue\Factory $realQueue;

    private static bool $templateReady = false;

    protected function setUp(): void
    {
        parent::setUp();
        if (getenv('FORMY_REVISION_PG_TEST') !== '1') {
            $this->markTestSkipped('Requires an explicitly provisioned, disposable formy_revision_*_test PostgreSQL database.');
        }
        $database = getenv('FORMY_REVISION_PG_DATABASE');
        $this->assertMatchesRegularExpression('/^formy_revision_[a-z0-9_]+_test$/D', $database);
        $this->assertTrue(function_exists('pcntl_fork'), 'The PostgreSQL race tests require pcntl.');
        config([
            'database.default' => 'pgsql',
            'database.connections.pgsql.url' => null,
            'database.connections.pgsql.host' => '127.0.0.1',
            'database.connections.pgsql.port' => getenv('FORMY_REVISION_PG_PORT'),
            'database.connections.pgsql.database' => $database,
            'database.connections.pgsql.username' => getenv('FORMY_REVISION_PG_USER'),
            'database.connections.pgsql.password' => getenv('FORMY_REVISION_PG_PASSWORD'),
            'database.connections.pgsql.search_path' => 'public',
            'formy.actor_provider' => 'auth',
            'queue.default' => 'sync',
        ]);
        DB::purge('pgsql');
        $this->freshDatabase($database);
        $this->assertSame($database, DB::selectOne('select current_database() as name')->name);
        $this->app->setLocale('en');
        Mail::fake();
        $this->realQueue = app('queue');
        Queue::fake();
        Http::preventStrayRequests();
    }

    /**
     * Migrate the disposable database once per process, keep it as a template,
     * and give every later test a byte-identical copy of that freshly migrated
     * schema. Re-running `migrate:fresh` (300+ migrations, template seeds) for
     * every case doubled with the migration set and pushed the suite past its
     * CI budget; cloning a template takes a fraction of a second.
     */
    private function freshDatabase(string $database): void
    {
        $template = substr($database, 0, -strlen('_test')).'_template';
        if (! self::$templateReady) {
            $this->assertSame($database, DB::selectOne('select current_database() as name')->name);
            $this->artisan('migrate:fresh', ['--force' => true])->assertExitCode(0);
            DB::disconnect('pgsql');
            $admin = $this->maintenanceConnection();
            $admin->exec('DROP DATABASE IF EXISTS "'.$template.'"');
            $this->terminateConnections($admin, $database);
            $admin->exec('CREATE DATABASE "'.$template.'" TEMPLATE "'.$database.'"');
            self::$templateReady = true;

            return;
        }
        DB::disconnect('pgsql');
        $admin = $this->maintenanceConnection();
        // FORCE also ends any connection a previous test's forked writer left behind.
        $admin->exec('DROP DATABASE IF EXISTS "'.$database.'" WITH (FORCE)');
        $admin->exec('CREATE DATABASE "'.$database.'" TEMPLATE "'.$template.'"');
    }

    private function maintenanceConnection(): \PDO
    {
        return new \PDO(
            'pgsql:host=127.0.0.1;port='.getenv('FORMY_REVISION_PG_PORT').';dbname=postgres;connect_timeout=5',
            getenv('FORMY_REVISION_PG_USER'),
            getenv('FORMY_REVISION_PG_PASSWORD'),
            [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION],
        );
    }

    private function terminateConnections(\PDO $admin, string $database): void
    {
        $statement = $admin->prepare('select pg_terminate_backend(pid) from pg_stat_activity where datname = ? and pid <> pg_backend_pid()');
        $statement->execute([$database]);
    }
}
