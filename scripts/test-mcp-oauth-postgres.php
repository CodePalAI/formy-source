#!/usr/bin/env php
<?php

use Illuminate\Filesystem\Filesystem;
use Symfony\Component\Process\ExecutableFinder;
use Symfony\Component\Process\Process;

require __DIR__.'/../api/vendor/autoload.php';

$root = realpath(__DIR__.'/..');
$run = bin2hex(random_bytes(10));
$container = 'formy-mcp-test-'.$run;
$database = 'formy_mcp_test_'.$run;
$runtime = $root.'/.e2e/mcp-postgres/'.$run;
$containerId = null;
$server = null;
$runtimeCreated = false;
$exit = 1;
$options = getopt('', ['suite:', 'backend:', 'filter:']);
$suite = $options['suite'] ?? 'auth';
$backend = $options['backend'] ?? 'docker';

try {
    $testFile = match ($suite) {
        'auth' => 'tests/Postgres/McpOAuthConcurrencyTest.php',
        'native-oauth-provenance' => 'tests/Postgres/NativeOAuthProvenanceTest.php',
        'operations' => 'tests/Postgres/McpOperationsConcurrencyTest.php',
        'authoring' => 'tests/Postgres/McpDraftAuthoringConcurrencyTest.php',
        'authority' => 'tests/Postgres/McpExecutionGrantConcurrencyTest.php',
        'lifecycle' => 'tests/Postgres/McpNativeLifecycleConcurrencyTest.php',
        'native-authority' => 'tests/Postgres/McpNativeAuthorityConcurrencyTest.php',
        'native-capability' => [
            'tests/Postgres/NativeEntitlementBootTest.php',
            'tests/Postgres/NativeEntitlementInstallationTest.php',
            'tests/Postgres/NativeEntitlementEpochTest.php',
            'tests/Postgres/NativeEntitlementBillingCallbackTest.php',
        ],
        'operation-runtime' => 'tests/Postgres/McpOperationRuntimeTest.php',
        'native-reads' => 'tests/Postgres/McpEntitledReadConcurrencyTest.php',
        'native-lifecycle' => [
            'tests/Postgres/NativeEntitlementLifecycleInstallationTest.php',
            'tests/Postgres/NativeEntitlementLifecycleCallbackTest.php',
            'tests/Postgres/NativeEntitlementFormCreationTest.php',
        ],
        'cancellation' => [
            'tests/Postgres/McpCancellationAuthorityTest.php',
            'tests/Postgres/McpCancellationConcurrencyTest.php',
        ],
        'entitlements' => [
            'tests/Postgres/NativeEntitlementRootsTest.php',
            'tests/Postgres/NativeEntitlementWritersTest.php',
            'tests/Postgres/NativeEntitlementConcurrencyTest.php',
            'tests/Postgres/NativeEntitlementFreezeTest.php',
            'tests/Postgres/NativeSubmissionQuotaTest.php',
        ],
        'runtime' => 'tests/Postgres/McpReadRuntimeTest.php',
        'runtime-source' => 'tests/Postgres/McpStoredReadSourceTest.php',
        'submissions' => 'tests/Postgres/McpSubmissionRuntimeTest.php',
        'native-submissions' => 'tests/Postgres/NativeSubmissionRevisionTest.php',
        'native-signing-cancel' => 'tests/Postgres/NativeSigningCancellationTest.php',
        'native-signing-remind' => [
            'tests/Postgres/NativeSigningReminderPreparationTest.php',
            'tests/Postgres/NativeSigningReminderPublicationTest.php',
        ],
        'submission-files' => 'tests/Postgres/NativeSubmissionFilesTest.php',
        'exports' => 'tests/Postgres/McpExportLifecycleTest.php',
        'artifacts-http' => 'tests/Postgres/McpArtifactHttpTest.php',
        'resource' => 'tests/Postgres/McpResourceInstallationTest.php',
        'clients' => 'tests/Postgres/McpClientRegistrationTest.php',
        'form-revisions' => [
            'tests/Integration/FormRevisionPostgresTest.php',
            'tests/Integration/McpFormTrashPostgresTest.php',
            'tests/Integration/FormIntegrationParentPostgresTest.php',
            'tests/Integration/JourneyParentPostgresTest.php',
            'tests/Integration/McpFormUnpublishPostgresTest.php',
            'tests/Integration/McpFormLifecycleAuthorityPostgresTest.php',
        ],
        default => throw new RuntimeException('The suite must be auth, native-oauth-provenance, operations, authoring, authority, lifecycle, entitlements, native-authority, native-capability, native-reads, native-lifecycle, cancellation, operation-runtime, runtime, runtime-source, submissions, native-submissions, native-signing-cancel, native-signing-remind, submission-files, exports, artifacts-http, resource, clients, or form-revisions.'),
    };
    if ($suite === 'form-revisions') {
        $database = 'formy_revision_'.$run.'_test';
    }
    if (PHP_VERSION_ID < 80300 || PHP_VERSION_ID >= 80400 || ! extension_loaded('pdo_pgsql')) {
        throw new RuntimeException('PHP 8.3 with pdo_pgsql is required.');
    }
    if (! in_array($backend, ['docker', 'local'], true)) {
        throw new RuntimeException('The backend must be docker or local.');
    }
    if (is_link($root.'/.e2e') || is_link($root.'/.e2e/mcp-postgres') || file_exists($runtime)
        || ! mkdir($runtime, 0700, true)) {
        throw new RuntimeException('Cannot create exclusive current-checkout runtime.');
    }
    $runtimeCreated = true;
    mkdir($runtime.'/views', 0700);
    $password = bin2hex(random_bytes(24));
    if ($backend === 'docker') {
        $start = new Process([
            'docker', 'run', '--detach', '--rm', '--pull', 'never', '--name', $container,
            '--label', 'formy.mcp.test='.hash('sha256', $root),
            '--publish', '127.0.0.1::5432', '--tmpfs', '/var/lib/postgresql/data',
            '--env', 'POSTGRES_USER=mcp_tests', '--env', 'POSTGRES_DB='.$database,
            '--env', 'POSTGRES_PASSWORD', 'postgres:16-alpine', '-c', 'timezone=Asia/Jerusalem',
        ], $root, ['POSTGRES_PASSWORD' => $password], timeout: 30);
        $start->mustRun();
        $containerId = trim($start->getOutput());
        $inspect = new Process(['docker', 'inspect', $containerId], $root, timeout: 10);
        $inspect->mustRun();
        $details = json_decode($inspect->getOutput(), true, 32, JSON_THROW_ON_ERROR)[0];
        $binding = $details['NetworkSettings']['Ports']['5432/tcp'][0] ?? [];
        if (($details['Config']['Labels']['formy.mcp.test'] ?? '') !== hash('sha256', $root)
            || ($binding['HostIp'] ?? '') !== '127.0.0.1' || ! ctype_digit($binding['HostPort'] ?? '')) {
            throw new RuntimeException('Container identity or loopback binding mismatch.');
        }
        $port = $binding['HostPort'];
    } else {
        $finder = new ExecutableFinder();
        $postgres = $finder->find('postgres');
        $initdb = $finder->find('initdb');
        if ($postgres === null || $initdb === null) {
            throw new RuntimeException('The local backend requires installed postgres and initdb binaries.');
        }
        $passwordFile = $runtime.'/postgres-password';
        if (file_put_contents($passwordFile, $password, LOCK_EX) === false || ! chmod($passwordFile, 0600)) {
            throw new RuntimeException('Cannot create the isolated database password file.');
        }
        $initialize = new Process([
            $initdb, '--pgdata='.$runtime.'/data', '--username=mcp_tests', '--pwfile='.$passwordFile,
            '--auth-host=scram-sha-256', '--auth-local=scram-sha-256', '--encoding=UTF8', '--locale=C',
            '--no-instructions',
        ], $root, timeout: 60);
        $initialize->mustRun();
        unlink($passwordFile);
        $reservation = stream_socket_server('tcp://127.0.0.1:0', $errorCode, $errorMessage);
        if ($reservation === false) {
            throw new RuntimeException('Cannot reserve an isolated loopback port.');
        }
        $address = stream_socket_get_name($reservation, false);
        if (! is_string($address) || ! preg_match('/\A127\.0\.0\.1:(\d+)\z/', $address, $portMatch)) {
            fclose($reservation);
            throw new RuntimeException('Invalid local PostgreSQL loopback reservation.');
        }
        $port = $portMatch[1];
        fclose($reservation);
        $server = new Process([
            $postgres, '-D', $runtime.'/data', '-h', '127.0.0.1', '-p', $port, '-k', '',
            '-c', 'shared_buffers=16MB', '-c', 'max_connections=20',
            '-c', 'timezone=Asia/Jerusalem',
            '-c', 'logging_collector=off', '-c', 'log_statement=none',
            '-c', 'log_min_error_statement=panic', '-c', 'log_error_verbosity=terse',
            '-c', 'log_min_messages=panic', '-c', 'log_connections=off', '-c', 'log_disconnections=off',
        ], $root, timeout: null);
        // Nothing reads the server's output while the tests run. Through a pipe,
        // its log (checkpoints, terminated connections, the errors tests
        // provoke) would fill it, and the next backend to log a line would block
        // in write() with its transaction open, stalling the suite to its timeout.
        $server->disableOutput();
        $server->start();
    }
    $pdo = null;
    $deadline = microtime(true) + 20;
    while ($pdo === null && microtime(true) < $deadline) {
        if ($server !== null && ! $server->isRunning()) {
            throw new RuntimeException('The test-owned PostgreSQL server exited before readiness.');
        }
        try {
            $initialDatabase = $backend === 'local' ? 'postgres' : $database;
            $pdo = new PDO('pgsql:host=127.0.0.1;port='.$port.';dbname='.$initialDatabase.';connect_timeout=1', 'mcp_tests', $password, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            ]);
        } catch (PDOException) {
            usleep(100000);
        }
    }
    if (! $pdo) {
        throw new RuntimeException('Disposable PostgreSQL did not become responsive.');
    }
    if ($backend === 'local') {
        if ($pdo->query('SHOW data_directory')->fetchColumn() !== realpath($runtime.'/data')
            || ! $server->isRunning()) {
            throw new RuntimeException('Local PostgreSQL is not the test-owned running cluster.');
        }
        $pdo->exec('CREATE DATABASE "'.$database.'"');
        $pdo = new PDO('pgsql:host=127.0.0.1;port='.$port.';dbname='.$database.';connect_timeout=1', 'mcp_tests', $password, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        ]);
    }
    $marker = 'formy-mcp:'.$run.':'.hash('sha256', $root);
    $pdo->exec('COMMENT ON DATABASE "'.$database.'" IS '.$pdo->quote($marker));
    $oid = (string) $pdo->query('SELECT oid FROM pg_database WHERE datname=current_database()')->fetchColumn();
    $serverTimezone = $pdo->query('SHOW TimeZone')->fetchColumn();
    echo 'Verified PostgreSQL '.$pdo->query('SHOW server_version')->fetchColumn().' in new ephemeral '.$backend
        .' runtime (server timezone '.$serverTimezone."); no shared data.\n";
    $pdo = null;
    $env = [
        'APP_ENV' => 'local', 'APP_BASE_PATH' => $root.'/api',
        'APP_KEY' => 'base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', 'APP_DEBUG' => 'false',
        'APP_URL' => 'http://127.0.0.1', 'FRONT_URL' => 'http://127.0.0.1',
        'DB_CONNECTION' => 'pgsql', 'DB_HOST' => '127.0.0.1', 'DB_PORT' => $port,
        'DB_DATABASE' => $database, 'DB_USERNAME' => 'mcp_tests', 'DB_PASSWORD' => $password,
        'DATABASE_URL' => '', 'DB_URL' => '', 'MCP_TEST_PG_DATABASE' => $database, 'MCP_TEST_PG_OID' => $oid,
        'MCP_TEST_PG_SERVER_TIMEZONE' => $serverTimezone,
        'FORMY_EMAIL_TEST_DATABASE' => '', 'LOG_CHANNEL' => '"null"', 'CACHE_STORE' => 'array',
        'SESSION_DRIVER' => 'array', 'QUEUE_CONNECTION' => 'sync', 'MAIL_MAILER' => 'array',
        // `.env.example` ships MAIL_FROM_ADDRESS=null, and an explicit null wins
        // over the config default, so the global From header is simply absent
        // and Symfony Mime rejects every message before it reaches a transport.
        // Pin a sender here the way the mailer itself is pinned above.
        'MAIL_FROM_ADDRESS' => 'synthetic-sender@example.test', 'MAIL_FROM_NAME' => 'Formy MCP tests',
        'SENTRY_LARAVEL_DSN' => '', 'SENTRY_DSN' => '', 'FILESYSTEM_DISK' => 'local',
        'BCRYPT_ROUNDS' => '4', 'JWT_SECRET' => 'synthetic-mcp-postgres-jwt-secret',
        'FORMY_ACTOR_PROVIDER' => 'auth', 'VIEW_COMPILED_PATH' => $runtime.'/views',
        // As in phpunit.xml: fixtures that publish a signature form must not
        // move their owner onto the signature-form trial's plan.
        'FORMY_PLAN_TRIAL_ENABLED' => 'false',
    ];
    foreach (['CONFIG', 'EVENTS', 'PACKAGES', 'SERVICES', 'ROUTES'] as $cache) {
        $env['APP_'.$cache.'_CACHE'] = $runtime.'/'.strtolower($cache).'.php';
    }
    foreach (['AUTH', 'FORM', 'SUBMISSION', 'INTEGRATION', 'BILLING', 'WORKSPACE', 'NAVIGATION', 'SECURITY', 'SYSTEM'] as $category) {
        $env['AUDIT_'.$category] = 'false';
    }
    if ($suite === 'form-revisions') {
        $env += [
            'FORMY_REVISION_PG_TEST' => '1',
            'FORMY_REVISION_PG_DATABASE' => $database,
            'FORMY_REVISION_PG_PORT' => $port,
            'FORMY_REVISION_PG_USER' => 'mcp_tests',
            'FORMY_REVISION_PG_PASSWORD' => $password,
            // libpq applies these to every connection, forked race writers
            // included (they tighten them further), so a lock nobody releases
            // fails its statement instead of stalling the run to the timeout.
            'PGOPTIONS' => '-c lock_timeout=60s -c statement_timeout=120s',
        ];
        foreach (['MCP_TEST_PG_DATABASE', 'MCP_TEST_PG_OID', 'MCP_TEST_PG_SERVER_TIMEZONE'] as $key) {
            $env[$key] = false;
        }
        $testCommand = [
            PHP_BINARY, '-d', 'memory_limit=-1', 'vendor/bin/pest', ...$testFile,
            '--compact', '--colors=never', '--do-not-cache-result', '--fail-on-warning', '--fail-on-deprecation',
        ];
        echo "Native form tests perform guarded fresh migrations in the verified disposable database.\n";
    } else {
        $migrate = new Process([PHP_BINARY, '-d', 'memory_limit=-1', 'tests/Postgres/mcp-oauth-worker.php', 'migrate'], $root.'/api', $env, timeout: 180);
        $migrate->run();
        if (! $migrate->isSuccessful()) {
            fwrite(STDERR, $migrate->getErrorOutput());
            throw new RuntimeException('Isolated database migration failed.');
        }
        echo $migrate->getOutput();
        $testCommand = [
            PHP_BINARY, '-d', 'memory_limit=-1', 'vendor/bin/phpunit', '--no-configuration', '--bootstrap', 'vendor/autoload.php',
            '--colors=never', '--do-not-cache-result', '--fail-on-warning', '--fail-on-deprecation',
            ...(is_array($testFile) ? $testFile : [$testFile]),
        ];
    }
    if (isset($options['filter']) && is_string($options['filter']) && $options['filter'] !== '') {
        $testCommand = [...$testCommand, '--filter', $options['filter']];
    }
    // Below the workflow's `timeout-minutes: 16` so a hung run is killed here
    // first, while its ephemeral container is still ours to remove.
    $tests = new Process($testCommand, $root.'/api', $env, timeout: 900);
    $exit = $tests->run(static function (string $type, string $output): void {
        fwrite($type === Process::ERR ? STDERR : STDOUT, $output);
    });
} catch (Throwable $exception) {
    fwrite(STDERR, 'MCP PostgreSQL qualification failed ('.$exception::class."). No shared database was targeted.\n");
} finally {
    if ($server !== null) {
        $server->stop(5, 2);
        if ($server->isRunning()) {
            fwrite(STDERR, "Failed to stop the test-owned local PostgreSQL server.\n");
            $exit = 1;
        } else {
            echo "Stopped the test-owned local PostgreSQL server.\n";
        }
    }
    if ($containerId !== null) {
        $stop = new Process(['docker', 'stop', '--time', '5', $containerId], $root, timeout: 15);
        $stop->run();
        if (! $stop->isSuccessful()) {
            fwrite(STDERR, 'Failed to stop test-owned container '.$containerId.".\n");
            $exit = 1;
        } else {
            echo "Stopped and removed the test-owned ephemeral database container.\n";
        }
    }
    if ($runtimeCreated && is_dir($runtime) && ! is_link($runtime)
        && ($server === null || ! $server->isRunning())) {
        (new Filesystem())->deleteDirectory($runtime);
    }
}

exit($exit);
