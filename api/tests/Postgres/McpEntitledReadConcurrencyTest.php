<?php

namespace Tests\Postgres;

use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Mcp\Auth\McpAuthorizationService;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpTokenService;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Runtime\McpReadDiscovery;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Nyholm\Psr7\ServerRequest;
use stdClass;
use Tests\Helpers\McpEntitledReads;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\NativeEntitlementPostgresTestCase;

final class McpEntitledReadConcurrencyTest extends NativeEntitlementPostgresTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        McpEntitledReads::configure();
    }

    public function test_actual_partial_summary_and_history_reads_use_current_native_owner_facts(): void
    {
        $fixture = $this->readFixture();
        $scopes = 0;
        $result = McpEntitledReads::read($fixture['context'], 'submissions.query', $fixture['partial'], function () use ($fixture, &$scopes): void {
            $scope = app(NativeEntitlementRoots::class)->current();
            $this->assertSame(EntitlementProfile::WorkspaceRead, $scope->witness()->profile);
            $this->assertSame([$fixture['owner']->id], array_map(fn ($owner) => $owner->user_id, $scope->witness()->value()->owners));
            $scopes++;
        });
        $this->assertSame(1, $scopes);
        $this->assertSame([$fixture['partial_id']], array_column($result->data->items, 'submission_id'));
        $this->assertSame('partial', $result->data->items[0]->status);
        $summary = (object) [
            'workspace_id' => $fixture['workspace']->id, 'form_id' => $fixture['form']->id, 'status' => 'completed',
            'filters' => [], 'group_by' => [], 'metrics' => [(object) ['kind' => 'records']], 'limit' => 1,
        ];
        $this->assertSame('1', McpEntitledReads::read($fixture['context'], 'submissions.analytics', $summary)->data->groups[0]->metrics[0]->value);
        McpEntitledReads::read($fixture['context'], 'forms.history.read', $fixture['history']);
        $fixture['owner']->subscriptions()->firstOrFail()->forceFill(['status' => 'canceled', 'ends_at' => now()->subDay()])->save();
        foreach (['submissions.query' => $fixture['partial'], 'forms.history.read' => $fixture['history']] as $operation => $arguments) {
            try {
                McpEntitledReads::read($fixture['context'], $operation, $arguments);
                $this->fail('Removed native feature remained available.');
            } catch (McpRuntimeFailure $exception) {
                $this->assertSame('entitlement_required', $exception->reason);
            }
        }
        $this->assertSame('1', McpEntitledReads::read($fixture['context'], 'submissions.analytics', $summary)->data->groups[0]->metrics[0]->value);
        foreach (EntitlementProfile::cases() as $profile) {
            $this->assertFalse(app(NativeEntitlementCapabilities::class)->supports($profile));
        }
    }

    public function test_real_http_keeps_completed_query_and_collected_partial_detail_without_native_capability(): void
    {
        $fixture = $this->readFixture();
        $completed = clone $fixture['partial'];
        $completed->status = 'completed';
        $response = $this->tool($fixture, 'submissions.query', $completed);
        $this->assertSame(200, $response['status']);
        $this->assertSame(false, $response['body']['result']['isError']);
        $this->assertSame($fixture['completed_id'], $response['body']['result']['structuredContent']['data']['items'][0]['submission_id']);
        $fixture['owner']->subscriptions()->firstOrFail()->forceFill(['status' => 'canceled', 'ends_at' => now()->subDay()])->save();
        $response = $this->tool($fixture, 'submissions.detail', (object) [
            'workspace_id' => $fixture['workspace']->id, 'form_id' => $fixture['form']->id,
            'submission_id' => $fixture['partial_id'], 'fields' => ['name'],
        ]);
        $this->assertSame(200, $response['status']);
        $this->assertSame('partial', $response['body']['result']['structuredContent']['data']['status']);
        $response = $this->tool($fixture, 'submissions.query', $fixture['partial']);
        $this->assertSame(200, $response['status']);
        $this->assertSame('operation_unavailable', $response['body']['result']['structuredContent']['code']);
        $response = $this->tool($fixture, 'forms.history.read', $fixture['history']);
        $this->assertSame(400, $response['status']);
        $this->assertSame(-32602, $response['body']['error']['code']);
    }

    public function test_completed_query_and_retained_partial_detail_do_not_wait_on_unneeded_owner_roots(): void
    {
        $fixture = $this->readFixture();
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($fixture['owner']->id);
        DB::table('native_entitlement_policy_state')->where('id', 1)->lockForUpdate()->firstOrFail();
        $completed = clone $fixture['partial'];
        $completed->status = 'completed';
        $workers = $this->startWorkers([
            ['read', $this->body($fixture, 'submissions.query', $completed)],
            ['read', $this->body($fixture, 'submissions.detail', (object) [
                'workspace_id' => $fixture['workspace']->id, 'form_id' => $fixture['form']->id,
                'submission_id' => $fixture['partial_id'], 'fields' => ['name'],
            ])],
        ]);
        $results = $this->results($workers);
        $this->assertSame($fixture['completed_id'], $results[0]['result']['data']['items'][0]['submission_id']);
        $this->assertSame('partial', $results[1]['result']['data']['status']);
        DB::rollBack();
    }

    public function test_partial_projection_holds_owner_and_global_native_roots_until_return(): void
    {
        $fixture = $this->readFixture();
        $holder = $this->startWorkers([['hold_read', $this->body($fixture, 'submissions.query', $fixture['partial'])]])[0];
        $this->assertHolding($holder);
        $unrelated = User::factory()->create();
        $writers = $this->startWorkers([
            ['grant', ['user_id' => $fixture['owner']->id, 'tier' => 'pro']],
            ['flag', ['user_id' => $unrelated->id, 'enabled' => true]],
        ]);
        $this->assertBlocked($writers);
        $this->releaseWorker($holder);
        $result = $this->results([$holder])[0];
        $this->results($writers);
        $this->assertSame($fixture['partial_id'], $result['result']['data']['items'][0]['submission_id']);
    }

    public function test_native_domain_discovery_holds_the_same_roots_and_never_becomes_a_later_grant(): void
    {
        $fixture = $this->readFixture();
        $body = $this->body($fixture, 'forms.history.read', $fixture['history']);
        $body['workspace_id'] = $fixture['workspace']->id;
        $holder = $this->startWorkers([['hold_read_discovery', $body]])[0];
        $this->assertHolding($holder);
        $writers = $this->startWorkers([['grant', ['user_id' => $fixture['owner']->id, 'tier' => 'pro']]]);
        $this->assertBlocked($writers);
        $this->releaseWorker($holder);
        $this->assertTrue($this->results([$holder])[0]['result']);
        $this->results($writers);
        $fixture['owner']->subscriptions()->firstOrFail()->forceFill(['status' => 'canceled', 'ends_at' => now()->subDay()])->save();
        $this->assertFalse(app(McpReadDiscovery::class)->discoverable(
            $fixture['context'],
            app(McpReadRegistry::class)->all()['forms.history.read']->adapter,
        ));
    }

    public function test_foreign_native_read_discovery_does_not_wait_for_a_victim_owner(): void
    {
        $fixture = $this->readFixture();
        $victim = $this->readFixture();
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($victim['owner']->id);
        $result = $this->results($this->startWorkers([
            ['read', $this->body($fixture, 'submissions.query', $victim['partial'])],
        ]))[0];
        $this->assertSame('not_found', $result['error']);
        DB::rollBack();
    }

    private function body(array $fixture, string $operation, stdClass $arguments): array
    {
        return [
            'reference' => get_object_vars(McpCredentialReference::fromContext($fixture['context'])),
            'operation' => $operation, 'arguments' => $arguments,
        ];
    }

    private function readFixture(): array
    {
        [$actor, $owner, $workspace, $form] = $this->nativeFixture();
        $form->forceFill(['properties' => [['id' => 'name', 'type' => 'text', 'name' => 'Name']]])->save();
        app(AdminSubscriptionService::class)->grantTier($owner, 'pro', 30);
        $ids = [];
        foreach (['completed', 'partial'] as $status) {
            $ids[$status] = DB::table('form_submissions')->insertGetId([
                'form_id' => $form->id, 'status' => $status,
                'data' => json_encode(['name' => 'A real '.$status.' answer'], JSON_THROW_ON_ERROR),
                'meta' => '{}', 'created_at' => now(), 'updated_at' => now(),
            ]);
        }
        $client = McpOAuth::client();
        $grants = ['forms.history.read', 'forms.metadata.read', 'submissions.read', 'submissions.aggregate', 'data.sensitive.read'];
        $verifier = Str::random(64);
        $params = [
            'client_id' => $client['client_id'], 'redirect_uri' => $client['redirect_uris'][0],
            'response_type' => 'code', 'scope' => 'mcp:use '.implode(' ', $grants),
            'state' => Str::random(40), 'resource' => config('mcp.formy.resource_url'),
            'code_challenge_method' => 'S256',
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        ];
        $issuer = app(McpAuthorizationService::class);
        $url = $issuer->begin((new ServerRequest('GET', '/mcp/oauth/authorize'))->withQueryParams($params));
        parse_str(parse_url($url, PHP_URL_QUERY), $query);
        parse_str(parse_url($url, PHP_URL_FRAGMENT), $fragment);
        McpOAuth::resetAuth();
        $browser = auth('api')->login($actor);
        $browserHash = hash('sha256', $browser);
        $bound = $issuer->bind($actor, $query['request_id'], $fragment['handoff'], $browserHash);
        $decision = $issuer->decide($actor, $query['request_id'], $browserHash, [
            'decision' => 'approve', 'decision_token' => $bound['decision_token'],
            'authority' => ['account_grants' => [], 'workspaces' => [[
                'workspace_id' => $workspace->id, 'grants' => $grants, 'forms' => null,
            ]]],
        ]);
        parse_str(parse_url($decision['redirect_url'], PHP_URL_QUERY), $redirect);
        $tokens = json_decode((string) app(McpTokenService::class)->exchange(
            (new ServerRequest('POST', '/mcp/oauth/token'))->withParsedBody([
                'grant_type' => 'authorization_code', 'client_id' => $client['client_id'],
                'redirect_uri' => $client['redirect_uris'][0], 'resource' => config('mcp.formy.resource_url'),
                'code' => $redirect['code'], 'code_verifier' => $verifier,
            ]),
        )->getBody(), true, 32, JSON_THROW_ON_ERROR);

        return [
            'actor' => $actor, 'owner' => $owner, 'workspace' => $workspace, 'form' => $form,
            'tokens' => $tokens, 'context' => McpOAuth::context($tokens['access_token']),
            'completed_id' => $ids['completed'], 'partial_id' => $ids['partial'],
            'partial' => (object) [
                'workspace_id' => $workspace->id, 'form_id' => $form->id, 'status' => 'partial',
                'fields' => ['name'], 'filters' => [], 'order' => [], 'limit' => 1, 'cursor' => null,
            ],
            'history' => (object) ['workspace_id' => $workspace->id, 'form_id' => $form->id, 'limit' => 1, 'cursor' => null],
        ];
    }

    private function tool(array $fixture, string $operation, stdClass $arguments): array
    {
        McpOAuth::resetAuth();
        $name = OperationRegistry::application()->get($operation)->plannedTool;
        $request = Request::create(config('mcp.formy.resource_url'), 'POST', [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json, text/event-stream',
            'HTTP_AUTHORIZATION' => 'Bearer '.$fixture['tokens']['access_token'],
            'HTTP_MCP_PROTOCOL_VERSION' => '2026-07-28', 'HTTP_MCP_METHOD' => 'tools/call', 'HTTP_MCP_NAME' => $name,
        ], json_encode([
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => [
                'name' => $name, 'arguments' => $arguments, '_meta' => [
                    'io.modelcontextprotocol/protocolVersion' => '2026-07-28',
                    'io.modelcontextprotocol/clientInfo' => ['name' => 'Native read qualification', 'version' => '1'],
                    'io.modelcontextprotocol/clientCapabilities' => new stdClass(),
                ],
            ],
        ], JSON_THROW_ON_ERROR));
        $kernel = app(Kernel::class);
        $response = $kernel->handle($request);
        $kernel->terminate($request, $response);

        return ['status' => $response->getStatusCode(), 'body' => json_decode($response->getContent(), true, 64, JSON_THROW_ON_ERROR)];
    }
}
