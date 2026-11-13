#!/usr/bin/env php
<?php

use Dotenv\Dotenv;
use Illuminate\Filesystem\Filesystem;
use Symfony\Component\Process\Process;
use Tests\Helpers\SheetsPostgresHarness;

require __DIR__ . '/../api/vendor/autoload.php';

$root = realpath(__DIR__ . '/..');
$sheetsQueue = defined('FORMY_SHEETS_POSTGRES_QUEUE') && FORMY_SHEETS_POSTGRES_QUEUE === true;
$label = $sheetsQueue ? 'Sheets PostgreSQL/queue' : 'Drive PostgreSQL';
$options = getopt('', ['container:', 'port:']);
$container = (string) ($options['container'] ?? '');
$port = (string) ($options['port'] ?? '');
$admin = null;
$database = null;
$databaseOid = null;
$marker = null;
$runtime = null;
$runtimeCreated = false;
$created = false;
$exitCode = 1;
$stage = 'validating local scope';

try {
    if (PHP_VERSION_ID < 80300 || PHP_VERSION_ID >= 80400 || !extension_loaded('pdo_pgsql')
        || !preg_match('/^opnform-codex-(\d+)-db-1$/D', $container, $match)
        || !ctype_digit($port) || (int) $port !== 20000 + (int) $match[1]) {
        throw new RuntimeException('Use PHP 8.3 with --container=<this-worktree-db> --port=<its-loopback-port>.');
    }

    $inspect = new Process([
        'docker', 'inspect', '--format',
        "{{json .Config.Labels}}\n{{json .NetworkSettings.Ports}}\n{{.State.Status}}",
        $container,
    ], $root, timeout: 10);
    $inspect->mustRun();
    $lines = explode("\n", trim($inspect->getOutput()));
    $labels = json_decode($lines[0], true, 512, JSON_THROW_ON_ERROR);
    $ports = json_decode($lines[1], true, 512, JSON_THROW_ON_ERROR);
    $binding = $ports['5432/tcp'][0] ?? [];
    if (($lines[2] ?? '') !== 'running'
        || realpath($labels['com.docker.compose.project.working_dir'] ?? '') !== $root
        || ($binding['HostIp'] ?? '') !== '127.0.0.1' || ($binding['HostPort'] ?? '') !== $port) {
        throw new RuntimeException('The named container/loopback port does not belong to this checkout.');
    }

    $envFile = $root . '/api/.env.codex';
    if (!is_file($envFile) || is_link($envFile)) {
        throw new RuntimeException('The current worktree api/.env.codex connection file is unavailable.');
    }
    $local = Dotenv::parse(file_get_contents($envFile));
    if (($local['DB_CONNECTION'] ?? '') !== 'pgsql'
        || ($local['DB_HOST'] ?? '') !== '127.0.0.1'
        || (string) ($local['DB_PORT'] ?? '') !== $port
        || !isset($local['DB_USERNAME'], $local['DB_PASSWORD'], $local['DB_DATABASE'])) {
        throw new RuntimeException('The worktree connection does not match the explicitly selected local container.');
    }

    $stage = 'creating a new disposable database';
    $admin = new PDO(
        'pgsql:host=127.0.0.1;port=' . $port . ';dbname=postgres;connect_timeout=5',
        $local['DB_USERNAME'],
        $local['DB_PASSWORD'],
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION],
    );
    $admin->exec("SET statement_timeout = '10s'");
    $run = bin2hex(random_bytes(10));
    $database = 'formy_drive_test_' . $match[1] . '_' . $run;
    $marker = 'formy-drive-concurrency:' . $run . ':' . hash('sha256', $root);
    $catalog = $admin->prepare("SELECT oid, datname, pg_get_userbyid(datdba) AS owner,
        shobj_description(oid, 'pg_database') AS marker FROM pg_database WHERE datname = ?");
    $catalog->execute([$database]);
    if ($catalog->fetch() || $database === $local['DB_DATABASE']) {
        throw new RuntimeException('Refusing to reuse any existing database.');
    }
    $admin->exec('CREATE DATABASE "' . $database . '" TEMPLATE template0');
    $created = true;
    $catalog->execute([$database]);
    $databaseOid = (string) $catalog->fetch(PDO::FETCH_ASSOC)['oid'];
    $admin->exec('COMMENT ON DATABASE "' . $database . '" IS ' . $admin->quote($marker));
    $runtime = $root . '/.e2e/drive-postgres/' . $run;
    if (is_link($root . '/.e2e') || is_link($root . '/.e2e/drive-postgres')
        || file_exists($runtime) || !mkdir($runtime, 0700, true)) {
        throw new RuntimeException('Cannot create an exclusive project-local test runtime directory.');
    }
    $runtimeCreated = true;
    mkdir($runtime . '/views', 0700);

    // Credentials stay in process memory/environment, never command arguments,
    // generated configuration files, or terminal output.
    $env = [
        'APP_ENV' => 'local',
        'APP_BASE_PATH' => $root . '/api',
        'APP_KEY' => 'base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
        'APP_DEBUG' => 'false',
        'APP_URL' => 'http://127.0.0.1',
        'FRONT_URL' => 'http://127.0.0.1',
        'DB_CONNECTION' => 'pgsql',
        'DB_HOST' => '127.0.0.1',
        'DB_PORT' => $port,
        'DB_DATABASE' => $database,
        'DB_USERNAME' => $local['DB_USERNAME'],
        'DB_PASSWORD' => $local['DB_PASSWORD'],
        'DATABASE_URL' => '',
        'DB_URL' => '',
        'FORMY_DRIVE_PG_DATABASE' => $database,
        'FORMY_DRIVE_PG_OID' => $databaseOid,
        'FORMY_DRIVE_PG_MARKER' => $marker,
        'FORMY_EMAIL_TEST_DATABASE' => '',
        'LOG_CHANNEL' => 'null',
        'CACHE_STORE' => 'array',
        'SESSION_DRIVER' => 'array',
        'QUEUE_CONNECTION' => 'sync',
        'MAIL_MAILER' => 'log',
        'FILESYSTEM_DISK' => 'local',
        'SENTRY_LARAVEL_DSN' => '',
        'SENTRY_DSN' => '',
        'GOOGLE_CLIENT_ID' => '',
        'GOOGLE_CLIENT_SECRET' => '',
        'BCRYPT_ROUNDS' => '4',
        'APP_CONFIG_CACHE' => $runtime . '/config.php',
        'APP_EVENTS_CACHE' => $runtime . '/events.php',
        'APP_PACKAGES_CACHE' => $runtime . '/packages.php',
        'APP_SERVICES_CACHE' => $runtime . '/services.php',
        'APP_ROUTES_CACHE' => $runtime . '/routes.php',
        'VIEW_COMPILED_PATH' => $runtime . '/views',
        // As in phpunit.xml: fixtures that publish a signature form must not
        // move their owner onto the signature-form trial's plan.
        'FORMY_PLAN_TRIAL_ENABLED' => 'false',
    ];
    foreach (['AUTH', 'FORM', 'SUBMISSION', 'INTEGRATION', 'BILLING', 'WORKSPACE', 'NAVIGATION', 'SECURITY', 'SYSTEM'] as $category) {
        $env['AUDIT_' . $category] = 'false';
    }

    echo 'Created test-only database ' . $database . '; PostgreSQL ' . $admin->query('SHOW server_version')->fetchColumn() . PHP_EOL;
    $php = $sheetsQueue ? [
        PHP_BINARY, '-d', 'memory_limit=-1', '-d', 'allow_url_fopen=1',
        '-d', 'disable_functions=' . SheetsPostgresHarness::DISABLED_NETWORK_FUNCTIONS,
    ] : [PHP_BINARY, '-d', 'memory_limit=-1'];
    $worker = $sheetsQueue ? 'tests/Postgres/sheets-queue-worker.php' : 'tests/Postgres/drive-concurrency-worker.php';
    $stage = 'migrating only the verified new database';
    $migration = new Process([
        ...$php, $worker, 'migrate',
    ], $root . '/api', $env, timeout: 120);
    $migration->run();
    if (!$migration->isSuccessful()) {
        fwrite(STDERR, $migration->getErrorOutput());
        throw new RuntimeException('The disposable database initializer failed.');
    }
    echo 'New-database initialization: ' . trim($migration->getOutput()) . PHP_EOL;

    $stage = 'running bounded concurrent PHP/PostgreSQL tests';
    $tests = new Process([
        ...$php, 'vendor/bin/phpunit',
        '--no-configuration', '--bootstrap', 'vendor/autoload.php', '--colors=never',
        '--do-not-cache-result',
        $sheetsQueue ? 'tests/Postgres/SheetsQueueConcurrencyTest.php' : 'tests/Postgres/DriveConcurrencyTest.php',
    ], $root . '/api', $env, timeout: $sheetsQueue ? 180 : 90);
    $exitCode = $tests->run(static function (string $type, string $output): void {
        fwrite($type === Process::ERR ? STDERR : STDOUT, $output);
    });
    if ($sheetsQueue && $exitCode === 0) {
        $stage = 'reading test-owned queue evidence';
        $summary = new Process([...$php, $worker, 'summary'], $root . '/api', $env, timeout: 20);
        $summary->mustRun();
        echo 'Local worker evidence: ' . trim($summary->getOutput()) . PHP_EOL;
    }
} catch (Throwable $exception) {
    // PDO/process exception details can include connection configuration.
    fwrite(STDERR, $label . ' check failed while ' . $stage . ' (' . $exception::class . ').' . PHP_EOL);
    if ($exception::class === RuntimeException::class) {
        fwrite(STDERR, $exception->getMessage() . PHP_EOL);
    }
    $exitCode = 1;
} finally {
    if ($created && $admin && $database && $databaseOid && $marker) {
        try {
            $catalog->execute([$database]);
            $row = $catalog->fetch(PDO::FETCH_ASSOC);
            if (!$row || $row['datname'] !== $database || (string) $row['oid'] !== $databaseOid
                || $row['owner'] !== $local['DB_USERNAME'] || !hash_equals($marker, (string) $row['marker'])
                || !preg_match('/^formy_drive_test_\d+_[a-f0-9]{20}$/D', $database)
                || $database === $local['DB_DATABASE']) {
                throw new RuntimeException('Disposable database identity changed; refusing cleanup.');
            }
            // No FORCE and no cluster-wide session termination: a leftover
            // connection causes a visible cleanup failure, never collateral damage.
            $admin->exec('DROP DATABASE "' . $database . '"');
            $catalog->execute([$database]);
            if ($catalog->fetch()) {
                throw new RuntimeException('Disposable database still exists after cleanup.');
            }
            echo 'Verified name/OID/owner/run marker, dropped only ' . $database . ', and confirmed it is absent.' . PHP_EOL;
        } catch (Throwable $exception) {
            fwrite(STDERR, 'Cleanup refused or failed for test-only database ' . $database . ' (' . $exception::class . ').' . PHP_EOL);
            $exitCode = 1;
        }
    }
    if ($runtimeCreated && $runtime !== null && is_dir($runtime) && !is_link($runtime)
        && $runtime === $root . '/.e2e/drive-postgres/' . ($run ?? '')) {
        (new Filesystem())->deleteDirectory($runtime);
    }
}

exit($exitCode);
