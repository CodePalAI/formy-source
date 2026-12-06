<?php

namespace Tests\Helpers;

use App\Service\Mcp\Clients\McpClientScopes;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\LoadConfiguration;
use Illuminate\Foundation\Bootstrap\RegisterProviders;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Symfony\Component\Process\Process;

final class NativeEntitlementInstallation
{
    private static ?array $keys = null;

    public static function boot(array $overrides = [], bool $installed = false): Application
    {
        $app = McpPostgresHarness::application();
        $storage = dirname(getenv('APP_CONFIG_CACHE')).'/native-capability-storage';
        if (is_link($storage) || (! is_dir($storage.'/framework') && ! mkdir($storage.'/framework', 0700, true))) {
            throw new RuntimeException('Cannot create owned native qualification storage.');
        }
        $app->useStoragePath($storage);
        $app->afterBootstrapping(LoadConfiguration::class, static function () use ($overrides, $installed): void {
            config([
                'app.debug' => false,
                'app.front_url' => 'https://formy.example.test',
                'app.maintenance.driver' => 'file',
                'formy.pricing_enabled' => true,
                'opnform.extra_pro_users_emails' => [],
                'native-entitlements.authority_generation' => 1,
                'queue.default' => 'database',
                'queue.connections.database.connection' => 'pgsql',
                'queue.connections.database.retry_after' => 360,
                'queue.connections.database.queue' => 'native-capability',
                'queue.failed.database' => 'pgsql',
                'mail.default' => 'array',
                'formy.moderation.recipient' => 'ops@example.test',
                'spam.enabled' => false,
                'mcp.formy.enabled' => false,
                'mcp.formy.oauth.enabled' => false,
                'mcp.formy.operations.modules' => [],
                'mcp.formy.operations.admission_enabled' => false,
                'mcp.formy.artifacts.enabled' => false,
            ]);
            if ($installed) {
                self::configureInstallation();
            }
            config($overrides);
        });
        $app->afterBootstrapping(RegisterProviders::class, static function (): void {
            Http::preventStrayRequests();
            Http::fake(static fn () => throw new RuntimeException('External HTTP is forbidden in native installation qualification.'));
        });
        $app->make(Kernel::class)->bootstrap();
        if (config('database.default') !== 'sqlite') {
            McpPostgresHarness::assertConnection();
        } elseif (config('database.connections.sqlite.database') !== ':memory:') {
            throw new RuntimeException('The wrong-driver negative control must use private in-memory SQLite.');
        }

        return $app;
    }

    public static function run(string $command, string $case = 'qualified'): array
    {
        $root = dirname(__DIR__, 3);
        $process = new Process([
            PHP_BINARY, '-d', 'memory_limit=-1', 'tests/Postgres/native-capability-worker.php', $command, $case,
        ], $root.'/api', timeout: 60);
        $process->run();
        if (! $process->isSuccessful()) {
            throw new RuntimeException('Native capability fixture failed: '.$process->getOutput().$process->getErrorOutput());
        }

        return json_decode(trim($process->getOutput()), true, 32, JSON_THROW_ON_ERROR);
    }

    public static function initializeOAuthPolicy(): void
    {
        McpManagedInstallation::initializePolicy();
    }

    private static function configureInstallation(): void
    {
        if (self::$keys === null) {
            $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
            if ($key === false || ! openssl_pkey_export($key, $private)) {
                throw new RuntimeException('Cannot create ephemeral OAuth qualification keys.');
            }
            self::$keys = [$private, openssl_pkey_get_details($key)['key']];
        }
        config([
            'mcp.formy.enabled' => true,
            'mcp.authorization_server' => 'https://formy-mcp.example.test',
            'mcp.formy.resource_url' => 'https://formy-mcp.example.test/mcp',
            'mcp.formy.oauth.enabled' => true,
            'mcp.formy.oauth.issuance_enabled' => true,
            'mcp.formy.oauth.consent_url' => 'https://formy.example.test/settings/mcp/consent',
            'mcp.formy.oauth.encryption_key' => str_repeat('native-qualification-', 3),
            'mcp.formy.oauth.private_key' => self::$keys[0],
            'mcp.formy.oauth.public_key' => self::$keys[1],
            'mcp.formy.oauth.registration_enabled' => true,
            'mcp.formy.oauth.registration_profiles' => [],
            'mcp.formy.clients.cache_store' => 'database',
            'mcp.formy.clients.profiles' => [[
                'id' => 'native-qualification', 'application_type' => 'web',
                'redirect_uris' => ['https://client.example.com/callback'],
                'token_endpoint_auth_method' => 'none', 'dynamic' => true, 'max_clients' => 100,
                'scope_ceiling' => McpClientScopes::known(),
            ]],
            'mcp.formy.oauth.throttle.register' => 100,
            'mcp.formy.operations.modules' => ['draft_authoring'],
            'mcp.formy.operations.admission_enabled' => true,
            'mcp.formy.runtime.cursor_key' => 'base64:'.base64_encode(random_bytes(32)),
            'mcp.formy.runtime.requests_per_ip_per_minute' => 1000,
            'mcp.formy.runtime.requests_per_user_per_minute' => 1000,
            'mcp.formy.runtime.requests_per_connection_per_minute' => 1000,
        ]);
    }
}
