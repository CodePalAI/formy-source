<?php

namespace Tests\Postgres;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Mcp\Auth\McpAuthorizationService;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Auth\McpTokenService;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Nyholm\Psr7\ServerRequest;
use stdClass;
use Tests\Helpers\McpEntitledReads;
use Tests\Helpers\McpManagedInstallation;
use Tests\Helpers\McpOAuth;

final class McpResourceInstallationTest extends TestCase
{
    public function createApplication(): Application
    {
        return McpManagedInstallation::boot([
            'mcp.formy.enabled' => true,
            'mcp.formy.runtime.cursor_key' => 'base64:'.base64_encode(random_bytes(32)),
            'native-entitlements.authority_generation' => 0,
        ], fakeQueue: true);
    }

    protected function setUp(): void
    {
        if (! getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run scripts/test-mcp-oauth-postgres.php --suite=resource.');
        }
        parent::setUp();
        McpManagedInstallation::initializePolicy();
        config(['native-entitlements.authority_generation' => 1]);
        McpEntitledReads::adoptConfiguration();
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertFalse($this->app->bound(McpReadRegistry::class));
    }

    protected function tearDown(): void
    {
        try {
            if (isset($this->app)) {
                $this->assertSame(0, DB::transactionLevel());
                Mail::assertNothingOutgoing();
                DB::disconnect();
            }
        } finally {
            parent::tearDown();
        }
    }

    public function test_actual_provider_boot_composes_real_adapters_and_executes_the_submission_module(): void
    {
        [$actor, $form, $first] = $this->fixtures();
        $token = $this->token($actor, $form);
        $tools = $this->rpc($token['access_token'], 'tools/list')->assertOk()->json('result.tools');
        $this->assertCount(12, $this->app->make(McpReadRegistry::class)->all());
        foreach (['formy_query_submissions', 'formy_get_submission'] as $name) {
            $this->assertContains($name, array_column($tools, 'name'));
        }
        $this->assertNotContains('formy_summarize_submissions', array_column($tools, 'name'));
        $this->assertNotContains('formy_list_folders', array_column($tools, 'name'));
        $this->assertFalse(app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::WorkspaceRead));

        $this->tool($token['access_token'], 'context.current', new stdClass())->assertOk()
            ->assertJsonPath('result.structuredContent.data.user_id', $actor->id);
        $this->tool($token['access_token'], 'submissions.query', $this->query($form))->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.items.0.submission_id', $first)
            ->assertJsonPath('result.structuredContent.data.items.0.fields.0.value.value', '  ');
        $detail = $this->tool($token['access_token'], 'submissions.detail', (object) [
            'workspace_id' => $form->workspace_id, 'form_id' => $form->id,
            'submission_id' => $first, 'fields' => ['amount'],
        ])->assertOk()->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.fields.0.value.value', '9007199254740993.123456');
        $this->assertSame(
            $detail->json('result.structuredContent'),
            json_decode($detail->json('result.content.0.text'), true, 32, JSON_THROW_ON_ERROR),
        );
        $this->tool($token['access_token'], 'submissions.analytics', $this->summary($form))
            ->assertBadRequest()->assertJsonPath('error.code', -32602);
        $summary = McpEntitledReads::read(McpOAuth::context($token['access_token']), 'submissions.analytics', $this->summary($form));
        $this->assertSame('9007199254740993.123456', $summary->data->groups[0]->metrics[0]->value);
    }

    public function test_installed_submission_budgets_reject_incomplete_aggregates_without_disabling_indexed_pages(): void
    {
        config(['mcp.formy.submissions.candidate_rows' => 2]);
        [$actor, $form] = $this->fixtures();
        $token = $this->token($actor, $form);
        $this->tool($token['access_token'], 'submissions.analytics', $this->summary($form))
            ->assertBadRequest()->assertJsonPath('error.code', -32602);
        $page = $this->tool($token['access_token'], 'submissions.query', $this->query($form))->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonCount(1, 'result.structuredContent.data.items');
        $this->assertIsString($page->json('result.structuredContent.data.next_cursor'));
        try {
            McpEntitledReads::read(McpOAuth::context($token['access_token']), 'submissions.analytics', $this->summary($form));
            $this->fail('The actual rooted summary accepted an incomplete aggregate.');
        } catch (ContractViolation $exception) {
            $this->assertSame(ErrorCode::Limit, $exception->errorCode);
        }
    }

    public function test_installed_resource_never_reuses_previous_connection_authority_and_honors_revocation(): void
    {
        [$actor, $form] = $this->fixtures();
        $full = $this->token($actor, $form);
        $this->tool($full['access_token'], 'submissions.query', $this->query($form))->assertOk()
            ->assertJsonPath('result.isError', false);
        $restricted = $this->token($actor, $form, ['submissions.read']);
        $this->tool($restricted['access_token'], 'submissions.query', $this->query($form))->assertOk()
            ->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'forbidden');
        app(McpRevocationService::class)->connection($full['connection_id']);
        $denial = $this->tool($full['access_token'], 'submissions.query', $this->query($form))->assertUnauthorized();
        $this->assertStringContainsString('resource_metadata=', $denial->headers->get('WWW-Authenticate'));
        $this->assertStringContainsString('no-store', $denial->headers->get('Cache-Control'));
    }

    private function fixtures(): array
    {
        $actor = User::factory()->create();
        $workspace = Workspace::factory()->create();
        $workspace->users()->attach($actor->id, ['role' => 'admin']);
        $form = Form::factory()->create([
            'workspace_id' => $workspace->id, 'creator_id' => $actor->id,
            'slug' => 'installed-'.Str::uuid(), 'visibility' => 'draft',
            'properties' => [
                ['id' => 'name', 'type' => 'text', 'name' => 'Name'],
                ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
            ],
        ])->fresh();
        $first = null;
        foreach ([
            '{"name":"  ","amount":"9007199254740993.123456"}',
            '{"name":"","amount":0}',
            '{"name":"last","amount":0}',
        ] as $data) {
            $id = DB::table('form_submissions')->insertGetId([
                'form_id' => $form->id, 'status' => 'completed', 'data' => $data,
                'created_at' => now(), 'updated_at' => now(),
            ]);
            $first ??= $id;
        }

        return [$actor, $form, $first];
    }

    private function token(User $actor, Form $form, array $grants = ['submissions.read', 'submissions.aggregate', 'data.sensitive.read']): array
    {
        $client = McpOAuth::managedClient();
        $verifier = Str::random(64);
        $authorization = app(McpAuthorizationService::class);
        $redirect = $authorization->begin((new ServerRequest('GET', '/mcp/oauth/authorize'))->withQueryParams([
            'client_id' => $client['client_id'], 'redirect_uri' => $client['redirect_uris'][0],
            'response_type' => 'code', 'scope' => 'mcp:use context.read '.implode(' ', $grants), 'state' => Str::random(40),
            'resource' => config('mcp.formy.resource_url'), 'code_challenge_method' => 'S256',
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        ]));
        parse_str(parse_url($redirect, PHP_URL_QUERY), $query);
        parse_str(parse_url($redirect, PHP_URL_FRAGMENT), $fragment);
        $browserHash = hash('sha256', Str::random(64));
        $bound = $authorization->bind($actor, $query['request_id'], $fragment['handoff'], $browserHash);
        $decision = $authorization->decide($actor, $query['request_id'], $browserHash, [
            'decision' => 'approve', 'decision_token' => $bound['decision_token'],
            'authority' => ['account_grants' => ['context.read'], 'workspaces' => [[
                'workspace_id' => $form->workspace_id, 'grants' => $grants,
                'forms' => [['form_id' => $form->id, 'field_ids' => ['name', 'amount']]],
            ]]],
        ]);
        parse_str(parse_url($decision['redirect_url'], PHP_URL_QUERY), $callback);
        $issued = app(McpTokenService::class)->exchange((new ServerRequest('POST', '/mcp/oauth/token'))->withParsedBody([
            'client_id' => $client['client_id'], 'grant_type' => 'authorization_code',
            'resource' => config('mcp.formy.resource_url'), 'code' => $callback['code'],
            'code_verifier' => $verifier, 'redirect_uri' => $client['redirect_uris'][0],
        ]));
        $tokens = json_decode((string) $issued->getBody(), true, 32, JSON_THROW_ON_ERROR);

        return ['access_token' => $tokens['access_token'], 'connection_id' => $decision['connection_id']];
    }

    private function query(Form $form): stdClass
    {
        return (object) [
            'workspace_id' => $form->workspace_id, 'form_id' => $form->id, 'status' => 'completed',
            'fields' => ['name'], 'filters' => [], 'order' => [], 'limit' => 1, 'cursor' => null,
        ];
    }

    private function summary(Form $form): stdClass
    {
        return (object) [
            'workspace_id' => $form->workspace_id, 'form_id' => $form->id, 'status' => 'completed',
            'filters' => [], 'group_by' => [],
            'metrics' => [(object) ['kind' => 'sum', 'field_id' => 'amount']], 'limit' => 10,
        ];
    }

    private function tool(string $token, string $operation, stdClass $arguments): TestResponse
    {
        return $this->rpc($token, 'tools/call', [
            'name' => OperationRegistry::application()->get($operation)->plannedTool, 'arguments' => $arguments,
        ]);
    }

    private function rpc(string $token, string $method, array $parameters = []): TestResponse
    {
        McpOAuth::resetAuth();
        $parameters['_meta'] = (object) [
            'io.modelcontextprotocol/protocolVersion' => '2026-07-28',
            'io.modelcontextprotocol/clientInfo' => (object) ['name' => 'Installed resource qualification', 'version' => '1'],
            'io.modelcontextprotocol/clientCapabilities' => new stdClass(),
        ];
        $headers = [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json, text/event-stream',
            'HTTP_AUTHORIZATION' => 'Bearer '.$token, 'HTTP_MCP_PROTOCOL_VERSION' => '2026-07-28', 'HTTP_MCP_METHOD' => $method,
        ];
        if ($method === 'tools/call') {
            $headers['HTTP_MCP_NAME'] = $parameters['name'];
        }

        return $this->call('POST', '/mcp', server: $headers, content: json_encode([
            'jsonrpc' => '2.0', 'id' => 1, 'method' => $method, 'params' => (object) $parameters,
        ], JSON_THROW_ON_ERROR));
    }
}
