<?php

namespace Tests\Postgres;

use App\Models\Forms\Form;
use App\Models\Mcp\McpArtifact;
use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Mcp\Artifacts\ArtifactState;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Cancellation\CancellationTool;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Exports\ExportComponents;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Runtime\McpOperationInstallation;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Runtime\Adapters\AccountReadAdapter;
use App\Service\Mcp\Runtime\McpReadPolicy;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Filesystem\Filesystem;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use stdClass;
use Symfony\Component\Process\Process;
use Tests\Helpers\McpExports;
use Tests\Helpers\McpManagedInstallation;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpPostgresHarness;
use Tests\Helpers\McpSafeFixtures;
use Tests\Helpers\McpAccountReadFixtures;

final class McpOperationRuntimeTest extends TestCase
{
    private string $root;

    public function createApplication(): Application
    {
        $app = McpPostgresHarness::application();
        $this->root = dirname(getenv('APP_CONFIG_CACHE')).'/operation-runtime-'.bin2hex(random_bytes(12));
        $this->assertTrue(mkdir($this->root, 0700));
        file_put_contents($this->root.'/.test-owner', hash('sha256', __FILE__));

        return McpManagedInstallation::boot([
            'app.debug' => false,
            ...($this->name() === 'test_managed_first_provider_account_read_and_complete_enriched_catalog_wire'
                ? [
                    'native-entitlements.authority_generation' => 1,
                    'queue.connections.database.retry_after' => 360,
                    'formy.moderation.recipient' => 'ops@example.test',
                    'spam.enabled' => false,
                ] : []),
            'app.front_url' => 'https://formy.example.test',
            'mcp.formy.enabled' => true,
            'mcp.formy.operations.modules' => ['cancellation', 'draft_authoring', 'form_lifecycle', 'submission_exports'],
            'mcp.formy.operations.admission_enabled' => true,
            'mcp.formy.artifacts.enabled' => true,
            'mcp.formy.artifacts.disk' => 'mcp-private',
            'filesystems.disks.mcp-private.root' => $this->root.'/objects',
            'mcp.formy.runtime.cursor_key' => 'base64:'.base64_encode(random_bytes(32)),
            'mcp.formy.runtime.max_response_bytes' => 65536,
            'mcp.formy.runtime.requests_per_ip_per_minute' => 1000,
            'mcp.formy.runtime.requests_per_user_per_minute' => 1000,
            'mcp.formy.runtime.requests_per_connection_per_minute' => 1000,
            'mcp.formy.oauth.registration_enabled' => true,
            'mcp-operations.queue' => 'mcp-runtime-'.bin2hex(random_bytes(8)),
            'queue.default' => 'database',
            'queue.connections.database.connection' => 'pgsql',
            'queue.failed.database' => 'pgsql',
        ], app: $app);
    }

    protected function setUp(): void
    {
        if (! getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run the owned PostgreSQL launcher with --suite=operation-runtime.');
        }
        parent::setUp();
        McpManagedInstallation::initializePolicy();
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertFalse($this->app->bound(McpReadRegistry::class));
        $this->assertTrue(Route::has('mcp.resource'));
        $this->assertTrue(Route::has('mcp.approvals.bind'));
        $this->assertTrue(Route::has('mcp.artifacts.content'));
        $this->assertFalse(app(OperationAdapters::class)->has('sending.dispatch', 1));
        $this->assertCount(9, app(McpOperationInstallation::class)->registry->all());
        $this->assertTrue(app(ExportComponents::class)->tool->ready());
        $this->assertTrue(app(CancellationTool::class)->ready());
    }

    protected function tearDown(): void
    {
        try {
            if (isset($this->app)) {
                $this->assertSame(0, DB::transactionLevel());
                Mail::assertNothingOutgoing();
                Storage::forgetDisk('mcp-private');
                DB::disconnect();
            }
            if (isset($this->root) && is_dir($this->root)) {
                $this->assertSame(hash('sha256', __FILE__), file_get_contents($this->root.'/.test-owner'));
                $this->assertTrue((new Filesystem())->deleteDirectory($this->root));
            }
        } finally {
            parent::tearDown();
        }
    }

    #[DataProvider('eras')]
    public function test_actual_sdk_admission_browser_approval_fresh_worker_records_and_download(string $version, string $format): void
    {
        $fixture = $this->fixture();
        $token = $fixture['tokens']['access_token'];
        $tools = $this->catalog($token, $version);
        $names = array_column($tools, 'name');
        foreach (['submissions.export', 'operations.status', 'operations.result'] as $id) {
            $this->assertContains($this->toolName($id), $names);
        }
        $this->assertNotContains($this->toolName('forms.fields.draft'), $names);
        $input = (object) ['operation' => 'submissions.export', ...get_object_vars(McpExports::input($fixture, ['format' => $format]))];
        $startedResponse = $this->tool($token, 'submissions.export', $input, $version)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.receipt.state', 'awaiting_approval');
        $this->assertTextParity($startedResponse);
        $started = $startedResponse->json('result.structuredContent.data');
        $id = $started['receipt']['operation_id'];
        $operation = McpOperation::findOrFail($id);
        $this->assertSame(1, $operation->execution_authority_version);
        $this->assertFalse($operation->executionGrant()->exists());
        $this->assertSame([], Storage::disk('mcp-private')->allFiles());
        $this->tool($token, 'submissions.export', $input, $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.receipt.operation_id', $id);
        $conflict = clone $input;
        $conflict->format = $format === 'json' ? 'csv' : 'json';
        $this->tool($token, 'submissions.export', $conflict, $version)->assertOk()
            ->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'idempotency_conflict');
        $this->tool($token, 'operations.status', (object) ['operation_id' => $id], $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.state', 'awaiting_approval');
        $this->tool($token, 'operations.result', (object) ['operation_id' => $id], $version)->assertOk()
            ->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'invalid_state');

        $this->approve($fixture, $started);
        $this->assertTrue($operation->fresh()->executionGrant()->exists());
        $this->tool($token, 'operations.result', (object) ['operation_id' => $id], $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.result.state', 'pending');
        $this->work($id);
        $this->assertSame('succeeded', $operation->fresh()->state);
        $artifact = McpArtifact::where('operation_id', $id)->sole();
        $this->assertSame(ArtifactState::Available, $artifact->state);
        $result = $this->tool($token, 'operations.result', (object) ['operation_id' => $id], $version)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.result.state', 'available')
            ->assertJsonPath('result.structuredContent.data.result.artifact.artifact_id', $artifact->id);
        $this->assertTextParity($result);
        $this->tool($token, 'submissions.export', $input, $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.receipt.operation_id', $id)
            ->assertJsonPath('result.structuredContent.data.result.artifact.artifact_id', $artifact->id);
        $this->assertSame(1, $operation->effects()->count());

        config(['mcp.formy.operations.admission_enabled' => false]);
        $paused = $this->catalog($token, $version);
        $this->assertNotContains($this->toolName('submissions.export'), array_column($paused, 'name'));
        $this->assertContains($this->toolName('operations.result'), array_column($paused, 'name'));
        $this->tool($token, 'submissions.export', $input, $version)->assertBadRequest()->assertJsonPath('error.code', -32602);
        $this->tool($token, 'operations.result', (object) ['operation_id' => $id], $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.result.state', 'available');
        $mime = \App\Service\Mcp\Exports\ExportFormat::from($format)->mediaType();
        McpOAuth::resetAuth();
        $download = $this->call('GET', '/mcp/artifacts/'.$artifact->id.'/content', server: [
            'HTTP_AUTHORIZATION' => 'Bearer '.$token, 'HTTP_ACCEPT' => $mime,
        ])->assertOk();
        $this->assertSame($artifact->content_hash, hash('sha256', $download->getContent()));
        $this->assertSame($mime.($format === 'xlsx' ? '' : '; charset=UTF-8'), $download->headers->get('Content-Type'));
        $this->assertStringContainsString('PRIVATE_EXPORT_CANARY', $download->getContent());
        $this->assertStringNotContainsString('PRIVATE_EXPORT_CANARY', Storage::disk('mcp-private')->get(Storage::disk('mcp-private')->allFiles()[0]));
        McpOAuth::resetAuth();
        $this->call('GET', '/mcp/artifacts/'.$artifact->id.'/content', server: [
            'HTTP_AUTHORIZATION' => 'Bearer '.$token,
            'HTTP_ACCEPT' => $format === 'json' ? 'text/csv' : 'application/json',
        ])->assertStatus(406)->assertDontSee('PRIVATE_EXPORT_CANARY', false);
    }

    public static function eras(): array
    {
        return [
            ['2026-07-28', 'json'], ['2026-07-28', 'csv'], ['2026-07-28', 'xlsx'],
            ['2025-11-25', 'json'], ['2025-11-25', 'csv'], ['2025-11-25', 'xlsx'],
            ['2025-06-18', 'json'], ['2025-06-18', 'csv'], ['2025-06-18', 'xlsx'],
        ];
    }

    #[DataProvider('cancellationEras')]
    public function test_installed_sdk_cancellation_has_fresh_approval_zero_effects_and_retained_records(string $version, bool $committed): void
    {
        $fixture = $this->fixture(cancellation: true);
        $operationCount = McpOperation::count();
        $token = $fixture['tokens']['access_token'];
        $names = array_column($this->catalog($token, $version), 'name');
        $this->assertContains($this->toolName('operations.cancel'), $names);
        $source = $this->tool($token, 'submissions.export', (object) [
            'operation' => 'submissions.export', ...get_object_vars(McpExports::input($fixture)),
        ], $version)->assertOk()->assertJsonPath('result.isError', false)->json('result.structuredContent.data');
        $origin = McpOperation::findOrFail($source['receipt']['operation_id']);
        if ($committed) {
            $this->approve($fixture, $source);
        }
        $before = $origin->fresh()->getAttributes();
        $input = (object) [
            'operation' => 'operations.cancel', 'operation_id' => $origin->id,
            'idempotency_key' => (string) Str::uuid(),
        ];
        $forged = (object) [...get_object_vars($input), 'approved' => true];
        $this->tool($token, 'operations.cancel', $forged, $version)->assertOk()
            ->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'invalid_input');
        $this->assertSame($operationCount + 1, McpOperation::count());

        $startedResponse = $this->tool($token, 'operations.cancel', $input, $version)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.receipt.state', 'awaiting_approval')
            ->assertJsonPath('result.structuredContent.data.receipt.operation_type', 'operations.cancel')
            ->assertJsonPath('result.structuredContent.data.receipt.total', 0);
        $this->assertTextParity($startedResponse);
        $started = $startedResponse->json('result.structuredContent.data');
        $command = McpOperation::findOrFail($started['receipt']['operation_id']);
        $this->assertSame($origin->id, $command->subject_operation_id);
        $this->assertSame($before, $origin->fresh()->getAttributes());
        $this->assertSame(0, $command->effects()->count());
        $this->tool($token, 'operations.result', (object) ['operation_id' => $command->id], $version)->assertOk()
            ->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'invalid_state');

        $this->approve($fixture, $started);
        $result = $this->tool($token, 'operations.result', (object) ['operation_id' => $command->id], $version)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.operation', 'operations.cancel')
            ->assertJsonPath('result.structuredContent.data.receipt.operation_id', $command->id)
            ->assertJsonPath('result.structuredContent.data.receipt.state', 'succeeded')
            ->assertJsonPath('result.structuredContent.data.result.target_operation_id', $origin->id)
            ->assertJsonPath('result.structuredContent.data.result.outcome', 'cancellation_requested')
            ->assertJsonPath('result.structuredContent.data.result.pending_approval_cancelled', ! $committed)
            ->assertJsonPath('result.structuredContent.data.result.newly_cancelled_items', $committed ? 1 : 0)
            ->assertJsonPath('result.structuredContent.data.result.rollback', 'not_performed')
            ->assertJsonPath('result.structuredContent.data.result.target_receipt_at_commit.state', 'cancelled');
        $this->assertTextParity($result);
        $recorded = $result->json('result.structuredContent.data.result');
        $this->assertSame(0, $command->effects()->count());
        $this->assertSame($operationCount + 2, McpOperation::count());
        $this->assertTrue($command->fresh()->executionGrant()->exists());
        $this->tool($token, 'operations.status', (object) ['operation_id' => $command->id], $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.operation_type', 'operations.cancel')
            ->assertJsonPath('result.structuredContent.data.total', 0)
            ->assertJsonPath('result.structuredContent.data.state', 'succeeded');
        $replay = $this->tool($token, 'operations.cancel', $input, $version)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.receipt.operation_id', $command->id);
        $this->assertSame($recorded, $replay->json('result.structuredContent.data.result'));

        if ($committed) {
            $this->work($origin->id, 'cancelled');
            $artifact = McpArtifact::where('operation_id', $origin->id)->sole();
            $this->assertSame(ArtifactState::Pending, $artifact->state);
            $this->assertNull($artifact->published_at);
            McpOAuth::resetAuth();
            $this->call('GET', '/mcp/artifacts/'.$artifact->id.'/content', server: [
                'HTTP_AUTHORIZATION' => 'Bearer '.$token, 'HTTP_ACCEPT' => 'application/json',
            ])->assertNotFound()->assertDontSee('PRIVATE_EXPORT_CANARY', false);
        } else {
            $this->assertSame(0, McpArtifact::where('operation_id', $origin->id)->count());
        }
        $this->assertSame('cancelled', $origin->fresh()->state);
        $this->assertSame([], Storage::disk('mcp-private')->allFiles());
        config(['mcp.formy.operations.admission_enabled' => false]);
        $paused = array_column($this->catalog($token, $version), 'name');
        $this->assertNotContains($this->toolName('operations.cancel'), $paused);
        $this->assertContains($this->toolName('operations.result'), $paused);
        $retained = $this->tool($token, 'operations.result', (object) ['operation_id' => $command->id], $version)->assertOk()
            ->assertJsonPath('result.isError', false);
        $this->assertSame($recorded, $retained->json('result.structuredContent.data.result'));
    }

    public static function cancellationEras(): array
    {
        return [
            ['2026-07-28', false], ['2026-07-28', true],
            ['2025-11-25', false], ['2025-11-25', true],
            ['2025-06-18', false], ['2025-06-18', true],
        ];
    }

    public function test_installed_cancellation_is_not_disclosed_or_callable_without_its_grant(): void
    {
        $fixture = $this->fixture();
        $operationCount = McpOperation::count();
        $token = $fixture['tokens']['access_token'];
        $this->assertNotContains($this->toolName('operations.cancel'), array_column($this->catalog($token), 'name'));
        $this->tool($token, 'operations.cancel', (object) [
            'operation' => 'operations.cancel', 'operation_id' => (string) Str::uuid(),
            'idempotency_key' => (string) Str::uuid(),
        ])->assertBadRequest()->assertJsonPath('error.code', -32602);
        $this->assertSame($operationCount, McpOperation::count());
    }

    public function test_cancellation_records_keep_original_control_scopes_and_live_connection_requirements(): void
    {
        $fixture = $this->fixture(cancellation: true);
        $token = $fixture['tokens']['access_token'];
        $source = $this->tool($token, 'submissions.export', (object) [
            'operation' => 'submissions.export', ...get_object_vars(McpExports::input($fixture)),
        ])->assertOk()->assertJsonPath('result.isError', false)->json('result.structuredContent.data');
        $started = $this->tool($token, 'operations.cancel', (object) [
            'operation' => 'operations.cancel', 'operation_id' => $source['receipt']['operation_id'],
            'idempotency_key' => (string) Str::uuid(),
        ])->assertOk()->assertJsonPath('result.isError', false)->json('result.structuredContent.data');
        $this->approve($fixture, $started);
        $scoped = $this->formPost('/mcp/oauth/token', [
            'grant_type' => 'refresh_token', 'client_id' => $fixture['client']['client_id'],
            'refresh_token' => $fixture['tokens']['refresh_token'], 'resource' => config('mcp.formy.resource_url'),
            'scope' => 'mcp:use '.implode(' ', McpExports::grants()),
        ])->assertOk()->json();
        McpManagedInstallation::assertToken($fixture['client'], $scoped, 'synthetic-managed-web');
        foreach (['operations.status', 'operations.result'] as $operation) {
            $denied = $this->tool($scoped['access_token'], $operation, (object) ['operation_id' => $started['receipt']['operation_id']])
                ->assertOk()->assertJsonPath('result.isError', true)
                ->assertJsonPath('result.structuredContent.code', 'not_found')
                ->assertJsonMissingPath('result.structuredContent.data');
            $this->assertTextParity($denied);
        }
        $this->browser($fixture['browser'], '/mcp/connections/'.$fixture['tokens']['connection_id'], [], 'DELETE')->assertSuccessful();
        $this->tool($scoped['access_token'], 'operations.status', (object) ['operation_id' => $started['receipt']['operation_id']])
            ->assertUnauthorized();
    }

    public function test_sdk_catalog_pages_preserve_all_registered_result_shapes(): void
    {
        $fixture = $this->fixture(cancellation: true);
        $token = $fixture['tokens']['access_token'];
        $complete = $this->catalog($token);
        $this->assertLessThan(50, count($complete));
        $firstPage = $this->rpc($token, 'tools/list', ['per_page' => 50])->assertOk();
        $this->assertIsString($firstPage->json('result.nextCursor'));
        $this->assertLessThan(count($complete), count($firstPage->json('result.tools')));
        $paged = [];
        $parameters = ['per_page' => 1];
        for ($page = 0; $page < count($complete); $page++) {
            $response = $this->rpc($token, 'tools/list', $parameters)->assertOk()->assertJsonCount(1, 'result.tools');
            $this->assertLessThanOrEqual(65536, strlen($response->getContent()));
            $paged[] = $response->json('result.tools.0');
            $next = $response->json('result.nextCursor');
            if ($page + 1 < count($complete)) {
                $this->assertIsString($next);
                $parameters['cursor'] = $next;
            } else {
                $this->assertNull($next);
            }
        }
        $this->assertSame($complete, $paged);
        $byName = array_column($paged, null, 'name');
        foreach (app(McpOperationInstallation::class)->records as $name => $contract) {
            $expected = json_decode(json_encode($contract->outputJsonSchema(), JSON_THROW_ON_ERROR), true, 128, JSON_THROW_ON_ERROR);
            $this->assertCount(10, $expected['oneOf']);
            $this->assertSame($expected, $byName[$name]['outputSchema']);
        }
        $first = $this->rpc($token, 'tools/list', ['per_page' => 1])->assertOk()->json('result.nextCursor');
        config(['mcp.formy.operations.admission_enabled' => false]);
        $this->rpc($token, 'tools/list', ['per_page' => 1, 'cursor' => $first])
            ->assertBadRequest()->assertJsonPath('error.code', -32602);
    }

    #[DataProvider('accountEras')]
    public function test_managed_first_provider_account_read_and_complete_enriched_catalog_wire(string $version): void
    {
        $fixture = $this->fixture(cancellation: true, account: true);
        $token = $fixture['tokens']['access_token'];
        $before = [
            config('mcp.formy.enabled'), config('mcp.formy.operations.admission_enabled'),
            config('mcp.formy.artifacts.enabled'), config('native-entitlements.authority_generation'),
        ];
        // Credential rows read per request, counted by table. One validation
        // reads the policy state, the client, its metadata version and its
        // identity once each; before that the first page read 85, 110, 71 and
        // 35, and the account read 44, 56, 37 and 18.
        $credentialReads = ['on' => false, 'tables' => []];
        DB::listen(function (QueryExecuted $query) use (&$credentialReads): void {
            if ($credentialReads['on'] && preg_match('/(?:from|into|update)\s+"?([a-z_]+)"?/i', $query->sql, $match) === 1
                && in_array($match[1], ['mcp_oauth_policy_state', 'mcp_oauth_clients', 'mcp_client_metadata_versions', 'mcp_client_identities'], true)) {
                $credentialReads['tables'][$match[1]] = ($credentialReads['tables'][$match[1]] ?? 0) + 1;
            }
        });
        $pages = $tools = $seen = [];
        $params = ['per_page' => 50];
        do {
            $credentialReads = ['on' => $pages === [], 'tables' => []];
            $response = $this->rpc($token, 'tools/list', $params, $version)->assertOk();
            if (count($pages) === 0) {
                ksort($credentialReads['tables']);
                $this->assertSame([
                    'mcp_client_identities' => 20, 'mcp_client_metadata_versions' => 26,
                    'mcp_oauth_clients' => 35, 'mcp_oauth_policy_state' => 25,
                ], $credentialReads['tables']);
            }
            $credentialReads['on'] = false;
            $bytes = $response->getContent();
            $this->assertLessThanOrEqual(65536, strlen($bytes));
            $wire = json_decode($bytes, false, 128, JSON_THROW_ON_ERROR);
            $pages[] = ['json' => $bytes, 'bytes' => strlen($bytes), 'sha256' => hash('sha256', $bytes)];
            foreach ($wire->result->tools as $tool) {
                $this->assertArrayNotHasKey($tool->name, $tools);
                $tools[$tool->name] = $tool;
            }
            $next = $wire->result->nextCursor ?? null;
            if ($next !== null) {
                $this->assertNotContains($next, $seen);
                $seen[] = $next;
                $params['cursor'] = $next;
            }
            $this->assertLessThan(20, count($pages));
        } while ($next !== null);
        $this->assertArrayHasKey('formy_get_account', $tools);
        foreach (['forms.fields.draft', 'forms.history.read', 'submissions.analytics', 'submissions.export', 'operations.status', 'operations.result', 'operations.cancel'] as $operation) {
            $this->assertArrayHasKey($this->toolName($operation), $tools);
        }
        $binding = app(McpReadRegistry::class)->all()['account.profile.read'];
        $this->assertInstanceOf(AccountReadAdapter::class, $binding->adapter);
        $this->assertInstanceOf(McpReadPolicy::class, $binding->policy);
        $this->assertSame($binding->policy, app(McpOperationPolicies::class)->forOperation('account.profile.read'));
        $queries = [];
        DB::listen(function (QueryExecuted $query) use (&$queries): void {
            $queries[] = [
                'sql' => $query->sql, 'transaction' => DB::transactionLevel(),
                'pdo' => DB::connection()->getPdo()->inTransaction(),
                'native_scope' => app(NativeEntitlementRoots::class)->current() !== null,
            ];
        });
        $credentialReads = ['on' => true, 'tables' => []];
        $result = $this->tool($token, 'account.profile.read', new stdClass(), $version)
            ->assertOk()->assertJsonPath('result.isError', false);
        $credentialReads['on'] = false;
        ksort($credentialReads['tables']);
        $this->assertSame([
            'mcp_client_identities' => 10, 'mcp_client_metadata_versions' => 13,
            'mcp_oauth_clients' => 16, 'mcp_oauth_policy_state' => 12,
        ], $credentialReads['tables']);
        $readQueries = $queries;
        $this->assertTextParity($result);
        $this->assertSame(McpAccountReadFixtures::native($fixture['user']), $result->json('result.structuredContent.data'));
        $this->assertLessThanOrEqual(65536, strlen($result->getContent()));
        $locks = $sources = [];
        foreach ($readQueries as $index => $query) {
            if (str_contains($query['sql'], 'from "users"') && str_contains($query['sql'], 'for no key update')) {
                $locks[] = $index;
            }
            if (str_contains($query['sql'], 'AS can_change_email')) {
                $sources[] = $index;
                $this->assertGreaterThanOrEqual(1, $query['transaction']);
                $this->assertTrue($query['pdo']);
                $this->assertFalse($query['native_scope']);
                $this->assertStringNotContainsString('shared_secret', $query['sql']);
            }
        }
        $this->assertNotEmpty($locks);
        $this->assertCount(2, $sources);
        $this->assertLessThan($sources[0], $locks[0]);
        $this->assertNotEmpty(array_filter(array_slice($readQueries, $sources[1] + 1), static fn (array $query): bool =>
            str_contains($query['sql'], 'from "mcp_oauth_principals"')));
        $invalid = $this->tool($token, 'account.profile.read', (object) ['user_id' => $fixture['user']->id + 1], $version)
            ->assertOk()->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'invalid_input')
            ->assertJsonMissingPath('result.structuredContent.data');
        McpAccountReadFixtures::duplicateMfa($fixture['user']);
        $ambiguous = $this->tool($token, 'account.profile.read', new stdClass(), $version)
            ->assertStatus(500)->assertJsonPath('error.code', -32603)
            ->assertJsonMissingPath('result')->assertDontSee($fixture['user']->email, false)
            ->assertDontSee('ACCOUNT_MFA_SECRET_CANARY', false);
        $this->assertSame(2, $fixture['user']->twoFactorAuth()->count());
        $this->assertSame($before, [
            config('mcp.formy.enabled'), config('mcp.formy.operations.admission_enabled'),
            config('mcp.formy.artifacts.enabled'), config('native-entitlements.authority_generation'),
        ]);
        $this->assertSame(0, DB::transactionLevel());
        $this->assertNull(app(NativeEntitlementRoots::class)->current());
        $schema = $tools['formy_get_account'];
        $receipt = [
            'operation' => 'account.profile.read', 'version' => 1, 'protocol' => $version,
            'provenance' => 'ordinary first provider, managed policy3 DCR, real browser JWT/PKCE, registered Laravel MCP',
            'pages' => $pages,
            'result_json' => $result->getContent(), 'invalid_input_json' => $invalid->getContent(),
            'ambiguous_mfa_json' => $ambiguous->getContent(),
            'input_schema_json' => json_encode($schema->inputSchema, JsonValue::FLAGS),
            'output_schema_json' => json_encode($schema->outputSchema, JsonValue::FLAGS),
            'catalog_names' => array_keys($tools),
            'maximum_page_bytes' => max(array_column($pages, 'bytes')),
            'result_bytes' => strlen($result->getContent()), 'response_limit' => 65536,
        ];
        foreach ([$token, $fixture['tokens']['refresh_token'], $fixture['browser'], $fixture['user']->password] as $private) {
            $this->assertStringNotContainsString($private, json_encode($receipt, JsonValue::FLAGS));
        }
        if (($path = getenv('MCP_ACCOUNT_WIRE_ARTIFACT')) !== false && $path !== '') {
            $path .= '.'.$version.'.json';
            $this->assertFileDoesNotExist($path);
            $bytes = json_encode($receipt, JsonValue::FLAGS | JSON_PRETTY_PRINT)."\n";
            $this->assertSame(strlen($bytes), file_put_contents($path, $bytes, LOCK_EX));
        }
    }

    public static function accountEras(): array
    {
        return [['2026-07-28'], ['2025-11-25'], ['2025-06-18']];
    }

    #[DataProvider('installationDrift')]
    public function test_http_rejects_canonical_or_configuration_drift_without_partial_catalogs(string $change): void
    {
        $fixture = $this->fixture();
        $this->rpc($fixture['tokens']['access_token'], 'tools/list')->assertOk();
        match ($change) {
            'configuration' => config(['mcp.formy.operations.modules' => ['submission_exports']]),
            'canonical policies' => app()->instance(McpOperationPolicies::class, new McpOperationPolicies()),
        };
        $response = $this->rpc($fixture['tokens']['access_token'], 'tools/list')->assertStatus(500)
            ->assertJsonMissingPath('result')
            ->assertDontSee($this->root, false)
            ->assertDontSee('PRIVATE_EXPORT_CANARY', false);
        $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
        $this->assertSame([], Storage::disk('mcp-private')->allFiles());
    }

    public static function installationDrift(): array
    {
        return [['configuration'], ['canonical policies']];
    }

    public function test_forged_approval_and_array_arguments_never_create_an_operation(): void
    {
        $fixture = $this->fixture();
        $input = (object) [
            'operation' => 'submissions.export',
            ...get_object_vars(McpExports::input($fixture)),
            'approved' => true,
        ];
        $before = McpOperation::count();
        $this->tool($fixture['tokens']['access_token'], 'submissions.export', $input)->assertOk()
            ->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'invalid_input');
        $this->rpc($fixture['tokens']['access_token'], 'tools/call', [
            'name' => $this->toolName('submissions.export'), 'arguments' => [],
        ])->assertBadRequest()->assertJsonPath('error.code', -32602);
        $this->assertSame($before, McpOperation::count());
    }

    public function test_original_output_and_download_require_current_scopes_and_live_connection(): void
    {
        $fixture = $this->fixture();
        $token = $fixture['tokens']['access_token'];
        $started = $this->tool($token, 'submissions.export', (object) [
            'operation' => 'submissions.export', ...get_object_vars(McpExports::input($fixture)),
        ])->assertOk()->assertJsonPath('result.isError', false)->json('result.structuredContent.data');
        $this->approve($fixture, $started);
        $id = $started['receipt']['operation_id'];
        $this->work($id);
        $artifact = McpArtifact::where('operation_id', $id)->sole();
        $scoped = $this->formPost('/mcp/oauth/token', [
            'grant_type' => 'refresh_token', 'client_id' => $fixture['client']['client_id'],
            'refresh_token' => $fixture['tokens']['refresh_token'], 'resource' => config('mcp.formy.resource_url'),
            'scope' => 'mcp:use operations.read artifacts.read',
        ])->assertOk()->json('access_token');
        foreach (['operations.status', 'operations.result'] as $operation) {
            $this->tool($scoped, $operation, (object) ['operation_id' => $id])->assertForbidden()
                ->assertJsonPath('error', 'insufficient_scope')
                ->assertJsonMissingPath('result')
                ->assertDontSee('PRIVATE_EXPORT_CANARY', false);
        }
        McpOAuth::resetAuth();
        $this->call('GET', '/mcp/artifacts/'.$artifact->id.'/content', server: [
            'HTTP_AUTHORIZATION' => 'Bearer '.$scoped, 'HTTP_ACCEPT' => 'application/json',
        ])->assertNotFound();
        $this->browser(
            $fixture['browser'],
            '/mcp/connections/'.$fixture['tokens']['connection_id'],
            [],
            'DELETE',
        )->assertSuccessful();
        $this->tool($scoped, 'operations.status', (object) ['operation_id' => $id])->assertUnauthorized();
        McpOAuth::resetAuth();
        $this->call('GET', '/mcp/artifacts/'.$artifact->id.'/content', server: [
            'HTTP_AUTHORIZATION' => 'Bearer '.$scoped, 'HTTP_ACCEPT' => 'application/json',
        ])->assertUnauthorized();
        $this->assertSame([], Storage::disk('mcp-private')->allFiles());
    }

    private function fixture(bool $cancellation = false, bool $account = false): array
    {
        $user = $account ? McpAccountReadFixtures::user(mfa: 'pending') : User::factory()->create([
            'email' => 'mcp-runtime-'.Str::uuid().'@example.test',
            'password' => Hash::make('Abcd@1234'),
        ]);
        $subscription = $user->subscriptions()->create(['type' => 'default', 'paddle_id' => Str::random(), 'status' => 'active']);
        $subscription->items()->create(['product_id' => Str::random(), 'price_id' => Str::random(), 'status' => 'active', 'quantity' => 1]);
        $workspace = Workspace::create(['name' => 'Native runtime qualification']);
        $user->workspaces()->attach($workspace, ['role' => 'admin']);
        $form = Form::factory()->forWorkspace($workspace)->createdBy($user)->create([
            'slug' => 'runtime-'.Str::uuid(), 'visibility' => 'draft',
            'description' => null, 'properties' => McpSafeFixtures::properties(),
        ])->fresh();
        $rowId = McpExports::row($form);
        McpOAuth::resetAuth();
        $browser = $this->postJson('/login', [
            'email' => $user->email, 'password' => 'Abcd@1234',
        ])->assertOk()->json('token');
        McpOAuth::resetAuth();
        $client = $this->postJson('/mcp/oauth/register', [
            'client_name' => 'Native runtime qualification', 'redirect_uris' => ['https://client.example.com/callback'],
            'token_endpoint_auth_method' => 'none', 'application_type' => 'web',
            'grant_types' => ['authorization_code', 'refresh_token'], 'response_types' => ['code'],
        ])->assertCreated()->json();
        $verifier = Str::random(64);
        $state = Str::random(40);
        $grants = McpExports::grants();
        if ($account) {
            $grants = array_values(array_unique([...$grants,
                'forms.metadata.read', 'forms.history.read', 'forms.drafts.write',
                'workspaces.read', 'integrations.read', 'submissions.aggregate',
            ]));
        }
        if ($cancellation) {
            $grants[] = Grant::JobsCancel->value;
            sort($grants, SORT_STRING);
        }
        McpOAuth::resetAuth();
        $redirect = $this->get('/mcp/oauth/authorize?'.http_build_query([
            'client_id' => $client['client_id'], 'redirect_uri' => $client['redirect_uris'][0],
            'response_type' => 'code', 'scope' => 'mcp:use '.implode(' ', [...$grants, ...($account ? ['account.read', 'context.read'] : [])]), 'state' => $state,
            'resource' => config('mcp.formy.resource_url'), 'code_challenge_method' => 'S256',
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        ]))->assertRedirect()->headers->get('Location');
        parse_str(parse_url($redirect, PHP_URL_QUERY), $query);
        parse_str(parse_url($redirect, PHP_URL_FRAGMENT), $fragment);
        $bound = $this->browser($browser, '/mcp/consent-requests/'.$query['request_id'].'/bind', [
            'handoff' => $fragment['handoff'],
        ])->assertOk();
        $decision = $this->browser($browser, '/mcp/consent-requests/'.$query['request_id'].'/decision', [
            'decision' => 'approve', 'decision_token' => $bound->json('decision_token'),
            'authority' => ['account_grants' => $account ? ['account.read', 'context.read'] : [], 'workspaces' => [[
                'workspace_id' => $workspace->id, 'grants' => $grants,
                'forms' => $account ? null : [[
                    'form_id' => $form->id,
                    'field_ids' => ['name', 'amount', 'secret', 'lines', 'lines::amount', 'lines::old', 'upload'],
                ]],
            ]]],
        ])->assertOk()->json();
        parse_str(parse_url($decision['redirect_url'], PHP_URL_QUERY), $callback);
        $this->assertSame($state, $callback['state']);
        $this->assertSame(config('mcp.authorization_server'), $callback['iss']);
        $tokens = $this->formPost('/mcp/oauth/token', [
            'grant_type' => 'authorization_code', 'client_id' => $client['client_id'],
            'redirect_uri' => $client['redirect_uris'][0], 'resource' => config('mcp.formy.resource_url'),
            'code' => $callback['code'], 'code_verifier' => $verifier,
        ])->assertOk()->json();
        $tokens['connection_id'] = $decision['connection_id'];
        McpManagedInstallation::assertToken($client, $tokens, 'synthetic-managed-web');

        return [
            'user' => $user, 'workspace' => $workspace, 'form' => $form, 'row_id' => $rowId,
            'browser' => $browser, 'client' => $client, 'tokens' => $tokens,
        ];
    }

    private function approve(array $fixture, array $started): void
    {
        parse_str(parse_url($started['approval']['url'], PHP_URL_FRAGMENT), $fragment);
        $bound = $this->browser($fixture['browser'], '/mcp/approvals/'.$started['approval']['approval_id'].'/bind', [
            'handoff' => $fragment['handoff'],
        ])->assertOk();
        $this->browser($fixture['browser'], '/mcp/approvals/'.$started['approval']['approval_id'].'/decision', [
            'decision' => 'approve', 'decision_token' => $bound->json('decision_token'), 'password' => 'Abcd@1234',
        ])->assertOk();
    }

    private function work(string $operationId, string $expectedState = 'succeeded'): void
    {
        $mcp = config('mcp');
        $mcp['formy']['enabled'] = false;
        $mcp['formy']['operations']['admission_enabled'] = false;
        $mcp['formy']['artifacts']['enabled'] = false;
        $worker = new Process([PHP_BINARY, '-d', 'memory_limit=-1', 'tests/Postgres/mcp-runtime-worker.php'], base_path(), timeout: 45);
        $worker->setInput(json_encode([
            'operation_id' => $operationId, 'root' => $this->root,
            'config' => [
                'mcp' => $mcp, 'mcp-operations' => config('mcp-operations'),
                'queue' => config('queue'), 'app.front_url' => config('app.front_url'),
            ],
        ], JSON_THROW_ON_ERROR)."\n");
        $worker->run();
        $this->assertSame(0, $worker->getExitCode(), $worker->getErrorOutput());
        $result = json_decode(trim($worker->getOutput()), true, 8, JSON_THROW_ON_ERROR);
        $this->assertSame([
            'state' => $expectedState, 'effect_state' => $expectedState, 'synthetic_adapter' => false,
            'admission_enabled' => false, 'resource_route' => false, 'artifact_route' => false,
        ], $result);
    }

    private function toolName(string $operation): string
    {
        return app(OperationRegistry::class)->get($operation)->plannedTool;
    }

    private function catalog(string $token, string $version = '2026-07-28'): array
    {
        $tools = $cursors = [];
        $parameters = ['per_page' => 50];
        for ($page = 0; $page < 1000; $page++) {
            $response = $this->rpc($token, 'tools/list', $parameters, $version)->assertOk();
            $this->assertLessThanOrEqual(65536, strlen($response->getContent()));
            $tools = [...$tools, ...$response->json('result.tools')];
            $next = $response->json('result.nextCursor');
            if ($next === null) {
                return $tools;
            }
            $this->assertIsString($next);
            $this->assertNotContains($next, $cursors);
            $cursors[] = $next;
            $parameters['cursor'] = $next;
        }
        $this->fail('The complete SDK catalog did not terminate within its configured item ceiling.');
    }

    private function tool(string $token, string $operation, stdClass $arguments, string $version = '2026-07-28'): TestResponse
    {
        return $this->rpc($token, 'tools/call', ['name' => $this->toolName($operation), 'arguments' => $arguments], $version);
    }

    private function rpc(string $token, string $method, array $parameters = [], string $version = '2026-07-28'): TestResponse
    {
        McpOAuth::resetAuth();
        if ($version === '2026-07-28') {
            $parameters['_meta'] = (object) [
                'io.modelcontextprotocol/protocolVersion' => $version,
                'io.modelcontextprotocol/clientInfo' => (object) ['name' => 'Native runtime qualification', 'version' => '1'],
                'io.modelcontextprotocol/clientCapabilities' => new stdClass(),
            ];
        }
        $headers = [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json, text/event-stream',
            'HTTP_AUTHORIZATION' => 'Bearer '.$token, 'HTTP_MCP_PROTOCOL_VERSION' => $version,
        ];
        if ($version === '2026-07-28') {
            $headers['HTTP_MCP_METHOD'] = $method;
            if ($method === 'tools/call') {
                $headers['HTTP_MCP_NAME'] = $parameters['name'];
            }
        }

        return $this->call('POST', '/mcp', server: $headers, content: json_encode([
            'jsonrpc' => '2.0', 'id' => 9, 'method' => $method, 'params' => (object) $parameters,
        ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
    }

    private function browser(string $token, string $path, array $body, string $method = 'POST'): TestResponse
    {
        McpOAuth::resetAuth();

        return $this->call($method, $path, server: [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
            'HTTP_ORIGIN' => 'https://formy.example.test', 'HTTP_AUTHORIZATION' => 'Bearer '.$token,
        ], content: json_encode($body, JSON_THROW_ON_ERROR));
    }

    private function formPost(string $path, array $body): TestResponse
    {
        McpOAuth::resetAuth();

        return $this->call('POST', $path, $body, server: [
            'CONTENT_TYPE' => 'application/x-www-form-urlencoded', 'HTTP_ACCEPT' => 'application/json',
        ], content: http_build_query($body));
    }

    private function assertTextParity(TestResponse $response): void
    {
        $this->assertSame($response->json('result.structuredContent'), json_decode($response->json('result.content.0.text'), true, 32, JSON_THROW_ON_ERROR));
    }
}
