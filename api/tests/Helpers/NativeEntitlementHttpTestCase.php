<?php

namespace Tests\Helpers;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use InvalidArgumentException;
use stdClass;

abstract class NativeEntitlementHttpTestCase extends TestCase
{
    public function createApplication(): Application
    {
        return NativeEntitlementInstallation::boot(installed: true);
    }

    protected function setUp(): void
    {
        if (! getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run native installation qualification in the owned PostgreSQL launcher.');
        }
        $advanced = NativeEntitlementInstallation::run('prepare');
        $this->assertSame($advanced['before'] + 1, $advanced['after']);
        parent::setUp();
        NativeEntitlementInstallation::initializeOAuthPolicy();
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        foreach ([EntitlementProfile::FormDefinition, EntitlementProfile::WorkspaceRead, EntitlementProfile::AccountWorkspaces] as $profile) {
            $this->assertTrue(app(NativeEntitlementCapabilities::class)->supports($profile));
        }
        $this->assertFalse(app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::SubmissionQuota));
    }

    protected function tearDown(): void
    {
        try {
            if (isset($this->app)) {
                $this->assertSame(0, DB::transactionLevel());
                $this->assertNull(app(NativeEntitlementRoots::class)->current());
                if (app()->isDownForMaintenance()) {
                    $this->assertSame(0, Artisan::call('up'));
                }
                DB::disconnect();
            }
        } finally {
            parent::tearDown();
        }
    }

    protected function fixture(array $formAttributes = [], ?array $grants = null, int $formCount = 1, bool $mfa = false): array
    {
        if ($formCount < 1 || $formCount > 26) {
            throw new InvalidArgumentException('Native HTTP qualification requires 1-26 fixture forms.');
        }
        $user = User::factory()->create([
            'email' => 'native-installation-'.Str::uuid().'@example.test',
            'password' => Hash::make('Abcd@1234'),
        ]);
        $workspace = Workspace::create(['name' => 'Native installation qualification']);
        $workspace->users()->attach($user, ['role' => 'admin']);
        $subscription = $user->subscriptions()->create([
            'type' => 'default', 'paddle_id' => 'native-installation-'.Str::uuid(), 'status' => 'active',
        ]);
        $subscription->items()->create([
            'product_id' => 'manual_pro', 'price_id' => 'native-installation-'.Str::uuid(),
            'status' => 'active', 'quantity' => 1,
        ]);
        $definitions = app(FormDefinitionOperations::class);
        $forms = [];
        for ($index = 0; $index < $formCount; $index++) {
            $form = Form::factory()->forWorkspace($workspace)->createdBy($user)->create(array_replace([
                'slug' => 'native-installation-'.Str::uuid(), 'visibility' => 'draft', 'description' => null,
                'properties' => [
                    ['id' => 'name', 'name' => 'Name', 'type' => 'text', 'logic' => [
                        'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
                            'identifier' => 'amount',
                            'value' => [
                                'property_meta' => ['id' => 'amount', 'type' => 'number'],
                                'operator' => 'greater_than', 'value' => 10,
                            ],
                        ]]],
                        'actions' => ['show-block'],
                    ]],
                    ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
                    ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => '{amount} * 2'],
                ],
            ], $formAttributes));
            $definitions->replace($user, $form, $form->definition_revision, $definitions->editableData($form));
            $forms[] = $form->refresh();
        }
        $form = $forms[0];
        $rows = [];
        foreach (['completed' => 12, 'partial' => 6] as $status => $amount) {
            $rows[$status] = DB::table('form_submissions')->insertGetId([
                'form_id' => $form->id, 'status' => $status,
                'data' => json_encode(['name' => 'NATIVE_'.$status.'_CANARY', 'amount' => $amount], JSON_THROW_ON_ERROR),
                'created_at' => now(), 'updated_at' => now(),
            ]);
        }
        McpOAuth::resetAuth();
        $browser = $this->postJson('/login', [
            'email' => $user->email, 'password' => 'Abcd@1234',
        ])->assertOk()->json('token');
        if ($mfa) {
            $user->createTwoFactorAuth();
            $user->enableTwoFactorAuth();
        }
        McpOAuth::resetAuth();
        $client = $this->postJson('/mcp/oauth/register', [
            'client_name' => 'Native capability qualification',
            'redirect_uris' => ['https://client.example.com/callback'],
            'token_endpoint_auth_method' => 'none', 'application_type' => 'web',
            'grant_types' => ['authorization_code', 'refresh_token'], 'response_types' => ['code'],
        ])->assertCreated()->json();
        $verifier = Str::random(64);
        $state = Str::random(40);
        $grants ??= [
            'forms.metadata.read', 'forms.drafts.write', 'forms.history.read', 'operations.read',
            'submissions.read', 'submissions.aggregate', 'data.sensitive.read',
        ];
        McpOAuth::resetAuth();
        $redirect = $this->get('/mcp/oauth/authorize?'.http_build_query([
            'client_id' => $client['client_id'], 'redirect_uri' => $client['redirect_uris'][0],
            'response_type' => 'code', 'scope' => 'mcp:use '.implode(' ', $grants), 'state' => $state,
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
            'authority' => ['account_grants' => [], 'workspaces' => [[
                'workspace_id' => $workspace->id, 'grants' => $grants,
                'forms' => array_map(static fn (Form $target): array => [
                    'form_id' => $target->id, 'field_ids' => null,
                ], $forms),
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
        McpManagedInstallation::assertToken($client, $tokens, 'native-qualification');

        return compact('user', 'workspace', 'subscription', 'form', 'forms', 'rows', 'browser', 'client', 'tokens');
    }

    protected function arguments(array $fixture, string $operation = 'forms.fields.draft', array $changes = []): stdClass
    {
        return json_decode(json_encode([
            'operation' => $operation,
            'workspace_id' => $fixture['workspace']->id, 'form_id' => $fixture['form']->id,
            'expected_revision' => $fixture['form']->fresh()->definition_revision,
            'idempotency_key' => (string) Str::uuid(),
            'changes' => [['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Full name']]],
            ...$changes,
        ], JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR);
    }

    protected function tool(string $token, string $operation, stdClass $arguments, string $version = '2026-07-28'): TestResponse
    {
        return $this->rpc($token, 'tools/call', [
            'name' => $this->toolName($operation), 'arguments' => $arguments,
        ], $version);
    }

    protected function toolName(string $operation): string
    {
        return app(OperationRegistry::class)->get($operation)->plannedTool;
    }

    protected function rpc(string $token, string $method, array $parameters = [], string $version = '2026-07-28'): TestResponse
    {
        McpOAuth::resetAuth();
        $headers = [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json, text/event-stream',
            'HTTP_AUTHORIZATION' => 'Bearer '.$token, 'HTTP_MCP_PROTOCOL_VERSION' => $version,
        ];
        if ($version === '2026-07-28') {
            $parameters['_meta'] = (object) [
                'io.modelcontextprotocol/protocolVersion' => $version,
                'io.modelcontextprotocol/clientInfo' => (object) ['name' => 'Native profile qualification', 'version' => '1'],
                'io.modelcontextprotocol/clientCapabilities' => new stdClass(),
            ];
            $headers['HTTP_MCP_METHOD'] = $method;
            if ($method === 'tools/call') {
                $headers['HTTP_MCP_NAME'] = $parameters['name'];
            }
        }

        return $this->call('POST', '/mcp', server: $headers, content: json_encode([
            'jsonrpc' => '2.0', 'id' => 7, 'method' => $method, 'params' => (object) $parameters,
        ], JSON_THROW_ON_ERROR));
    }

    protected function browser(string $token, string $path, array $body, string $method = 'POST'): TestResponse
    {
        McpOAuth::resetAuth();

        return $this->call($method, $path, server: [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
            'HTTP_ORIGIN' => 'https://formy.example.test', 'HTTP_AUTHORIZATION' => 'Bearer '.$token,
        ], content: json_encode($body, JSON_THROW_ON_ERROR));
    }

    protected function formPost(string $path, array $body): TestResponse
    {
        McpOAuth::resetAuth();

        return $this->call('POST', $path, $body, server: [
            'CONTENT_TYPE' => 'application/x-www-form-urlencoded', 'HTTP_ACCEPT' => 'application/json',
        ], content: http_build_query($body));
    }

    protected function advance(): int
    {
        $this->assertSame(0, Artisan::call('down'));
        try {
            $this->assertSame(0, Artisan::call('native-entitlements:advance', ['--acknowledge-writer-drain' => true]));

            return DB::table('native_entitlement_policy_state')->where('id', 1)->value('operator_revision');
        } finally {
            $this->assertSame(0, Artisan::call('up'));
        }
    }
}
