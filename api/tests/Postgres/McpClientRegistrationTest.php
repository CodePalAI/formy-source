<?php

namespace Tests\Postgres;

use App\Models\Mcp\Clients\McpClientIdentity;
use App\Models\Mcp\Clients\McpClientMetadataVersion;
use App\Models\Mcp\McpOAuthClient;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOAuthPolicyLifecycle;
use App\Service\Mcp\Clients\McpClientDatabaseBudget;
use App\Service\Mcp\Clients\McpClientFetchBudget;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use App\Service\Mcp\Clients\McpClientMetadata;
use App\Service\Mcp\Clients\McpClientMetadataLimits;
use App\Service\Mcp\Clients\McpClientMetadataUrl;
use App\Service\Mcp\Clients\McpClientProfile;
use App\Service\Mcp\Clients\McpClientProfiles;
use App\Service\Mcp\Clients\McpClientVersionStore;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use PDO;
use Symfony\Component\Process\InputStream;
use Symfony\Component\Process\Process;
use Tests\Helpers\McpPostgresHarness;
use Tests\Helpers\McpOAuth;

final class McpClientRegistrationTest extends TestCase
{
    private array $workers = [];

    public function createApplication(): Application
    {
        return McpPostgresHarness::boot();
    }

    protected function setUp(): void
    {
        if (! getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run scripts/test-mcp-oauth-postgres.php --suite=clients.');
        }
        parent::setUp();
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        if (! Schema::hasTable('cache')) {
            Schema::create('cache', function (Blueprint $table): void {
                $table->string('key')->primary();
                $table->text('value');
                $table->integer('expiration');
            });
            Schema::create('cache_locks', function (Blueprint $table): void {
                $table->string('key')->primary();
                $table->string('owner');
                $table->integer('expiration');
            });
        }
    }

    protected function tearDown(): void
    {
        foreach ($this->workers as [$process]) {
            if ($process->isRunning()) {
                $process->stop(0.2);
            }
        }
        if (isset($this->app)) {
            while (DB::transactionLevel() > 0) {
                DB::rollBack();
            }
            Mail::assertNothingOutgoing();
            DB::disconnect();
        }
        parent::tearDown();
    }

    public function test_concurrent_same_document_registration_has_one_internal_identity(): void
    {
        $fixture = $this->fixture();
        DB::beginTransaction();
        DB::table('mcp_oauth_limits')->where('id', 'clients')->lockForUpdate()->firstOrFail();
        $workers = [$this->start($fixture, false), $this->start($fixture, false)];
        foreach ($workers as $worker) {
            $worker[1]->write("GO\n");
        }
        $this->assertWaiting($workers);
        DB::commit();
        $results = array_map($this->workerResult(...), $workers);
        $this->assertSame($results[0]['result'], $results[1]['result']);
        $this->assertSame(1, McpOAuthClient::query()->where('registration_profile', $fixture['profile'])->count());
        $this->assertSame(1, McpClientMetadataVersion::query()->where('profile_id', $fixture['profile'])->count());
        $client = McpOAuthClient::query()->findOrFail($results[0]['result']);
        app(McpClientIdentifiers::class)->assertCurrent($client);
        $this->assertNull(app(McpClientIdentifiers::class)->findActiveProtocol($client->id));
    }

    public function test_registration_capacity_is_serialized_across_distinct_client_identifiers(): void
    {
        $fixture = $this->fixture(1, 2);
        DB::beginTransaction();
        DB::table('mcp_oauth_limits')->where('id', 'clients')->lockForUpdate()->firstOrFail();
        $workers = [
            $this->start($fixture, false),
            $this->start([...$fixture, 'url' => $fixture['urls'][1]], false),
        ];
        foreach ($workers as $worker) {
            $worker[1]->write("GO\n");
        }
        $this->assertWaiting($workers);
        DB::commit();
        $results = array_map($this->workerResult(...), $workers);
        $this->assertCount(1, array_filter($results, fn (array $result): bool => isset($result['result'])));
        $this->assertSame(['registration_limit_exceeded'], array_values(array_column($results, 'error')));
        $this->assertSame(1, McpOAuthClient::query()->where('registration_profile', $fixture['profile'])->count());
    }

    public function test_retirement_waits_for_shared_client_users_and_restores_outer_transaction_settings_on_timeout(): void
    {
        $fixture = $this->fixture();
        $first = $this->activate($fixture);
        $other = $this->independentConnection();
        $other->beginTransaction();
        $lock = $other->prepare('SELECT id FROM mcp_oauth_clients WHERE id = ? FOR SHARE');
        $lock->execute([$first->id]);
        DB::beginTransaction();
        DB::statement("SET LOCAL lock_timeout = '1500ms'");
        DB::statement("SET LOCAL statement_timeout = '2s'");
        $started = microtime(true);
        try {
            $this->activate([...$fixture, 'name' => 'Changed publisher']);
            $this->fail('A client still protected by a shared lock must not be retired.');
        } catch (McpOAuthException $exception) {
            $this->assertSame('server_error', $exception->error);
            $this->assertSame(503, $exception->status);
        } finally {
            $other->commit();
        }
        $this->assertLessThan(2.0, microtime(true) - $started);
        $this->assertGreaterThan(0.7, microtime(true) - $started);
        $this->assertSame(1, DB::transactionLevel());
        $this->assertSame('1500ms', DB::selectOne("SELECT current_setting('lock_timeout') AS value")->value);
        $this->assertSame('2s', DB::selectOne("SELECT current_setting('statement_timeout') AS value")->value);
        $this->assertFalse($first->fresh()->revoked);
        $this->assertSame(1, (int) DB::selectOne('SELECT 1 AS value')->value);
        $second = $this->activate([...$fixture, 'name' => 'Changed publisher']);
        DB::commit();
        $this->assertNotSame($first->id, $second->id);
        $this->assertTrue($first->fresh()->revoked);
        $this->assertSame($second->id, app(McpClientIdentifiers::class)->findActiveProtocol($fixture['url'])->id);
    }

    public function test_database_budget_never_widens_a_stricter_existing_statement_limit(): void
    {
        DB::beginTransaction();
        DB::statement("SET LOCAL lock_timeout = '25ms'");
        DB::statement("SET LOCAL statement_timeout = '50ms'");
        $values = app(McpClientDatabaseBudget::class)->transaction(fn () => DB::selectOne(
            "SELECT current_setting('lock_timeout') AS lock_value, current_setting('statement_timeout') AS statement_value"
        ));
        $this->assertSame('25ms', $values->lock_value);
        $this->assertSame('50ms', $values->statement_value);
        $this->assertSame('25ms', DB::selectOne("SELECT current_setting('lock_timeout') AS value")->value);
        DB::commit();
    }

    public function test_published_profile_retirement_serializes_with_real_client_share_and_never_revives_old_versions(): void
    {
        $fixture = $this->fixture();
        $first = $this->activate($fixture);
        app(McpOAuthPolicyLifecycle::class)->quiesce();
        $other = $this->independentConnection();
        $other->beginTransaction();
        $lock = $other->prepare('SELECT id FROM mcp_oauth_clients WHERE id = ? FOR SHARE');
        $lock->execute([$first->id]);
        $changed = [...$fixture, 'max_clients' => 21, 'action' => 'publish-profiles'];
        $worker = $this->start($changed);
        try {
            $this->assertWaiting([$worker]);
            $this->assertFalse($first->fresh()->revoked);
        } finally {
            $other->commit();
        }
        $this->assertSame('published', $this->workerResult($worker)['result']);
        $this->assertTrue($first->fresh()->revoked);
        app()->instance(McpClientProfiles::class, new McpClientProfiles([
            new McpClientProfile(
                $fixture['profile'],
                'web',
                ['https://client.example.com/callback'],
                cimdIdentifiers: $fixture['urls'],
                maxClients: 21
            ),
        ]));
        app(McpOAuthPolicyLifecycle::class)->activate();
        $second = $this->activate($changed);
        $this->assertNotSame($first->id, $second->id);
        app()->instance(McpClientProfiles::class, new McpClientProfiles([
            new McpClientProfile(
                $fixture['profile'],
                'web',
                ['https://client.example.com/callback'],
                cimdIdentifiers: $fixture['urls'],
                maxClients: $fixture['max_clients']
            ),
        ]));
        McpOAuth::publishProfiles();
        $third = $this->activate($fixture);
        $this->assertNotSame($first->id, $third->id);
        $this->assertNotSame($second->id, $third->id);
        $this->assertTrue($first->fresh()->revoked);
        $this->assertTrue($second->fresh()->revoked);
    }

    public function test_observed_security_change_remains_retired_when_the_version_quota_is_exhausted(): void
    {
        $fixture = $this->fixture(1);
        $first = $this->activate($fixture);
        try {
            $this->activate([...$fixture, 'name' => 'Changed publisher']);
            $this->fail('Replacement capacity must not be fabricated.');
        } catch (McpOAuthException $exception) {
            $this->assertSame('registration_limit_exceeded', $exception->error);
        }
        $this->assertTrue($first->fresh()->revoked);
        $this->assertNull(app(McpClientIdentifiers::class)->findActiveProtocol($fixture['url']));
        $this->assertSame('metadata_changed', McpClientIdentity::query()->where('current_client_id', $first->id)->firstOrFail()->state);
    }

    public function test_atomic_cache_leases_limit_concurrent_fetches_across_real_php_processes(): void
    {
        $fixture = [...$this->fixture(), 'action' => 'hold-budget', 'key' => hash('sha256', Str::uuid())];
        $worker = $this->start($fixture);
        $this->waitForOutput($worker[0], 'HELD');
        $budget = new McpClientFetchBudget(
            Cache::store('database'),
            new McpClientMetadataLimits(maxConcurrent: 1),
            app(McpOAuthConfig::class)
        );
        try {
            $budget->run(hash('sha256', Str::uuid()), fn () => 'must-not-run');
            $this->fail('The held shared-cache slot must exclude a second process.');
        } catch (McpOAuthException $exception) {
            $this->assertSame('request_limit_exceeded', $exception->error);
        }
        $worker[1]->write("RELEASE\n");
        $this->assertSame('released', $this->workerResult($worker)['result']);
        $this->assertSame('after-release', $budget->run(hash('sha256', Str::uuid()), fn () => 'after-release'));
    }

    private function fixture(int $maxClients = 20, int $urls = 1): array
    {
        $id = 'pg-client-'.Str::lower(Str::random(12));
        $identifiers = array_map(fn (int $n): string => 'https://client.example.com/'.$id.'-'.$n.'.json', range(1, $urls));
        app()->instance(McpClientProfiles::class, new McpClientProfiles([
            new McpClientProfile($id, 'web', ['https://client.example.com/callback'], cimdIdentifiers: $identifiers, maxClients: $maxClients),
        ]));
        McpOAuth::publishProfiles();

        return [
            'action' => 'activate', 'profile' => $id, 'urls' => $identifiers,
            'url' => $identifiers[0], 'name' => 'PostgreSQL metadata fixture', 'max_clients' => $maxClients,
        ];
    }

    private function activate(array $fixture): McpOAuthClient
    {
        $metadata = McpClientMetadata::cimd(McpClientMetadataUrl::from($fixture['url']), json_encode([
            'client_id' => $fixture['url'], 'client_name' => $fixture['name'],
            'redirect_uris' => ['https://client.example.com/callback'],
            'token_endpoint_auth_method' => 'none', 'grant_types' => ['authorization_code', 'refresh_token'],
            'response_types' => ['code'],
        ], JSON_THROW_ON_ERROR), app(McpClientProfiles::class)->get($fixture['profile']));

        return app(McpClientVersionStore::class)->activate($metadata, 300, static fn () => null);
    }

    private function start(array $fixture, bool $go = true): array
    {
        $input = new InputStream();
        $input->write(json_encode($fixture, JSON_THROW_ON_ERROR)."\n");
        $process = new Process([PHP_BINARY, '-d', 'memory_limit=-1', 'tests/Postgres/mcp-client-worker.php'], base_path(), timeout: 10);
        $process->setInput($input);
        $process->start();
        $this->waitForOutput($process, 'READY:');
        $this->assertSame(1, preg_match('/READY:([0-9]+)/', $process->getOutput(), $match));
        $worker = [$process, $input, (int) $match[1]];
        $this->workers[] = $worker;
        if ($go) {
            $input->write("GO\n");
        }

        return $worker;
    }

    private function assertWaiting(array $workers): void
    {
        $deadline = microtime(true) + 0.7;
        do {
            foreach ($workers as $worker) {
                $worker[0]->isRunning();
            }
            DB::select('SELECT pg_stat_clear_snapshot()');
            $blocked = DB::table('pg_stat_activity')->whereIn('pid', array_column($workers, 2))
                ->where('datname', getenv('MCP_TEST_PG_DATABASE'))->where('wait_event_type', 'Lock')
                ->whereRaw('cardinality(pg_blocking_pids(pid)) > 0')->count();
            if ($blocked === count($workers)) {
                $this->assertSame(count($workers), $blocked);

                return;
            }
            usleep(1000);
        } while (microtime(true) < $deadline);
        $this->fail('Independent client-registration backends did not reach the expected database lock.');
    }

    private function waitForOutput(Process $process, string $marker): void
    {
        $deadline = microtime(true) + 3;
        do {
            if (str_contains($process->getOutput(), $marker)) {
                $this->assertStringContainsString($marker, $process->getOutput());

                return;
            }
            if (! $process->isRunning()) {
                break;
            }
            usleep(1000);
        } while (microtime(true) < $deadline);
        $this->fail('Client worker did not reach its protocol barrier: '.$process->getErrorOutput());
    }

    private function workerResult(array $worker): array
    {
        $worker[1]->close();
        $worker[0]->wait();
        $this->assertTrue($worker[0]->isSuccessful(), $worker[0]->getErrorOutput());
        $lines = array_values(array_filter(explode("\n", trim($worker[0]->getOutput())), fn (string $line): bool => str_starts_with($line, '{')));
        $this->assertCount(1, $lines);

        return json_decode($lines[0], true, 16, JSON_THROW_ON_ERROR);
    }

    private function independentConnection(): PDO
    {
        return new PDO(
            'pgsql:host=127.0.0.1;port='.getenv('DB_PORT').';dbname='.getenv('MCP_TEST_PG_DATABASE'),
            getenv('DB_USERNAME'),
            getenv('DB_PASSWORD'),
            [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION],
        );
    }
}
