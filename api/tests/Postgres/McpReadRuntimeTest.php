<?php

namespace Tests\Postgres;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Mcp\Auth\McpAuthorizationService;
use App\Service\Mcp\Auth\McpTokenService;
use App\Service\Mcp\Contracts\OperationRegistry;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Nyholm\Psr7\ServerRequest;
use stdClass;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpPostgresHarness;
use Tests\Helpers\McpReadRuntime;

final class McpReadRuntimeTest extends TestCase
{
    public function createApplication(): Application
    {
        return McpPostgresHarness::boot();
    }

    protected function setUp(): void
    {
        if (!getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run scripts/test-mcp-oauth-postgres.php --suite=runtime.');
        }
        parent::setUp();
        McpReadRuntime::configure();
        $this->assertSame('pgsql', DB::connection()->getDriverName());
    }

    protected function tearDown(): void
    {
        if (isset($this->app)) {
            Mail::assertNothingOutgoing();
            DB::disconnect();
        }
        parent::tearDown();
    }

    public function test_real_postgres_keyset_reads_keep_equal_timestamps_deterministic(): void
    {
        [$user, $workspace, $forms] = $this->fixtures();
        $token = $this->token($user, $workspace);
        $arguments = (object) ['workspace_id' => $workspace->id, 'limit' => 1, 'cursor' => null];
        $expectedRevisions = [];
        foreach ($forms as $form) {
            $expectedRevisions[$form->id] = $form->definition_revision;
        }
        $seen = [];
        do {
            $response = $this->callTool($token, 'forms.list', $arguments)->assertOk()->assertJsonPath('result.isError', false);
            $page = $response->json('result.structuredContent.data');
            $this->assertCount(1, $page['items']);
            $seen[] = $page['items'][0]['form_id'];
            $this->assertSame($expectedRevisions[end($seen)], $page['items'][0]['revision']);
            $arguments->cursor = $page['next_cursor'];
            $this->assertLessThanOrEqual(count($forms), count($seen));
        } while ($arguments->cursor !== null);

        $this->assertSame(array_map(static fn (Form $form): int => $form->id, $forms), $seen);
        $this->assertSame(0, DB::transactionLevel());
    }

    public function test_postgres_list_filters_grants_before_peek_and_keeps_empty_scopes_empty(): void
    {
        [$user, $workspace, $forms] = $this->fixtures();
        $token = $this->token($user, $workspace, [$forms[0]->id, $forms[2]->id]);
        $arguments = (object) ['workspace_id' => $workspace->id, 'limit' => 1, 'cursor' => null];
        $first = $this->callTool($token, 'forms.list', $arguments)->assertOk()->assertJsonPath('result.isError', false);
        $first->assertJsonPath('result.structuredContent.data.items.0.form_id', $forms[0]->id);
        $arguments->cursor = $first->json('result.structuredContent.data.next_cursor');
        $this->assertIsString($arguments->cursor);
        $this->callTool($token, 'forms.list', $arguments)->assertOk()
            ->assertJsonPath('result.structuredContent.data.items.0.form_id', $forms[2]->id)
            ->assertJsonPath('result.structuredContent.data.next_cursor', null);
        $forms[0]->delete();
        $forms[2]->delete();
        $arguments->cursor = null;
        $this->callTool($token, 'forms.list', $arguments)->assertOk()->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.items', [])
            ->assertJsonPath('result.structuredContent.data.next_cursor', null);
        $this->assertSame(1, $workspace->forms()->count());
    }

    public function test_postgres_metadata_projections_and_query_bound_cursors_use_real_types(): void
    {
        [$user, $workspace, $forms] = $this->fixtures();
        $token = $this->token($user, $workspace);
        $form = $forms[0];
        $response = $this->callTool($token, 'forms.read', (object) ['workspace_id' => $workspace->id, 'form_id' => $form->id])
            ->assertOk()->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.revision', $form->definition_revision);
        $settings = array_column($response->json('result.structuredContent.data.settings'), 'value', 'setting');
        $this->assertIsBool($settings['set_branding.transparent_background']);
        $page = $this->callTool($token, 'forms.list', (object) ['workspace_id' => $workspace->id, 'limit' => 1, 'cursor' => null])->assertOk();
        $cursor = $page->json('result.structuredContent.data.next_cursor');
        $this->callTool($token, 'forms.list', (object) ['workspace_id' => $workspace->id, 'limit' => 2, 'cursor' => $cursor])
            ->assertOk()->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'invalid_cursor');
    }

    private function fixtures(): array
    {
        $user = User::factory()->create();
        $workspace = Workspace::create(['name' => 'PostgreSQL read qualification']);
        $workspace->users()->attach($user->id, ['role' => 'admin']);
        $forms = [];
        for ($index = 0; $index < 3; $index++) {
            $form = Form::factory()->create([
                'workspace_id' => $workspace->id, 'creator_id' => $user->id,
                'title' => 'Read '.$index, 'slug' => (string) Str::uuid(), 'visibility' => 'draft',
                'properties' => [['id' => 'name', 'type' => 'text', 'name' => 'Name']],
            ])->fresh();
            $form->timestamps = false;
            $form->updated_at = '2026-09-20 12:00:00';
            $form->save();
            $forms[] = $form->fresh();
        }

        return [$user, $workspace, $forms];
    }

    private function token(User $user, Workspace $workspace, ?array $ids = null): string
    {
        $client = McpOAuth::client();
        $verifier = Str::random(64);
        $authorization = app(McpAuthorizationService::class);
        $redirect = $authorization->begin((new ServerRequest('GET', '/mcp/oauth/authorize'))->withQueryParams([
            'client_id' => $client['client_id'], 'redirect_uri' => $client['redirect_uris'][0],
            'response_type' => 'code', 'scope' => 'mcp:use forms.metadata.read workspaces.read', 'state' => Str::random(40),
            'resource' => config('mcp.formy.resource_url'), 'code_challenge_method' => 'S256',
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        ]));
        parse_str(parse_url($redirect, PHP_URL_QUERY), $query);
        parse_str(parse_url($redirect, PHP_URL_FRAGMENT), $fragment);
        $browserHash = hash('sha256', Str::random(64));
        $bound = $authorization->bind($user, $query['request_id'], $fragment['handoff'], $browserHash);
        $decision = $authorization->decide($user, $query['request_id'], $browserHash, [
            'decision' => 'approve', 'decision_token' => $bound['decision_token'],
            'authority' => ['account_grants' => [], 'workspaces' => [[
                'workspace_id' => $workspace->id, 'grants' => ['forms.metadata.read', 'workspaces.read'],
                'forms' => $ids === null ? null : array_map(static fn (int $id): array => ['form_id' => $id, 'field_ids' => ['name']], $ids),
            ]]],
        ]);
        parse_str(parse_url($decision['redirect_url'], PHP_URL_QUERY), $callback);
        $issued = app(McpTokenService::class)->exchange((new ServerRequest('POST', '/mcp/oauth/token'))->withParsedBody([
            'client_id' => $client['client_id'], 'grant_type' => 'authorization_code',
            'resource' => config('mcp.formy.resource_url'), 'code' => $callback['code'],
            'code_verifier' => $verifier, 'redirect_uri' => $client['redirect_uris'][0],
        ]));

        return json_decode((string) $issued->getBody(), true, 32, JSON_THROW_ON_ERROR)['access_token'];
    }

    private function callTool(string $token, string $operation, stdClass $arguments): TestResponse
    {
        McpOAuth::resetAuth();
        $name = OperationRegistry::application()->get($operation)->plannedTool;
        $body = json_encode([
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => [
                'name' => $name, 'arguments' => $arguments,
                '_meta' => [
                    'io.modelcontextprotocol/protocolVersion' => '2026-07-28',
                    'io.modelcontextprotocol/clientInfo' => ['name' => 'PostgreSQL qualification', 'version' => '1'],
                    'io.modelcontextprotocol/clientCapabilities' => new stdClass(),
                ],
            ],
        ], JSON_THROW_ON_ERROR);

        return $this->call('POST', '/mcp', server: [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json, text/event-stream',
            'HTTP_AUTHORIZATION' => 'Bearer '.$token, 'HTTP_MCP_PROTOCOL_VERSION' => '2026-07-28',
            'HTTP_MCP_METHOD' => 'tools/call', 'HTTP_MCP_NAME' => $name,
        ], content: $body);
    }
}
