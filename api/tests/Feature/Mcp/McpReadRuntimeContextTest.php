<?php

use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Runtime\McpRuntimeRegistration;
use App\Service\Mcp\Schemas\ErrorEnvelope;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Transport\McpToolCallHandler;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpReadRuntime;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(fn () => McpReadRuntime::configure());

it('runs actual OAuth through early HTTP SDK canonical handler and a validated context read', function (string $version) {
    $user = $this->createUser();
    $token = McpReadRuntime::token($user, ['account_grants' => ['context.read'], 'workspaces' => []]);
    $response = McpReadRuntime::call($token['access_token'], 'context.current', version: $version);
    $response->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.operation', 'context.current')
        ->assertJsonPath('result.structuredContent.state', 'read')
        ->assertJsonPath('result.structuredContent.data.user_id', $user->id)
        ->assertJsonPath('result.structuredContent.data.connection_id', $token['connection_id']);
    $data = $response->json('result.structuredContent.data');
    expect(array_keys($data))->toBe(['user_id', 'client_id', 'connection_id', 'consent_version', 'policy_version', 'account_grants', 'workspaces'])
        ->and($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and(app('request')->attributes->has(McpCredentialContext::REQUEST_ATTRIBUTE))->toBeFalse();
    if ($version === '2026-07-28') {
        $response->assertJsonPath('result.resultType', 'complete');
    } else {
        expect($response->json('result'))->not->toHaveKeys(['resultType', '_meta', 'ttlMs']);
    }
    expect($response->getContent())->not->toContain($token['access_token'], $token['refresh_token'], $user->email);
})->with(['2026-07-28', '2025-11-25', '2025-06-18']);

it('advertises only executable authorized tools and their actual narrow schemas', function () {
    $token = McpReadRuntime::token($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    $response = McpReadRuntime::request($token['access_token'])->assertOk();
    $tools = $response->json('result.tools');

    expect(array_column($tools, 'name'))->toBe(['formy_get_context'])
        ->and($tools[0]['inputSchema']['additionalProperties'])->toBeFalse()
        ->and($tools[0]['annotations']['readOnlyHint'])->toBeTrue()
        ->and($tools[0]['outputSchema']['oneOf'])->toHaveCount(2)
        ->and($response->json('result.cacheScope'))->toBe('private')
        ->and($response->json('result.ttlMs'))->toBe(0);
});

it('returns closed error envelopes for tool validation in both qualified eras', function (string $version) {
    $token = McpReadRuntime::token($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    $response = McpReadRuntime::call($token['access_token'], 'context.current', (object) ['secret' => 'never-return-this'], $version)
        ->assertOk()->assertJsonPath('result.isError', true)
        ->assertJsonPath('result.structuredContent.kind', 'error')
        ->assertJsonPath('result.structuredContent.code', 'invalid_input')
        ->assertDontSee('never-return-this', false);
    $envelope = json_decode(json_encode($response->json('result.structuredContent'), JSON_THROW_ON_ERROR));
    expect((new SchemaValidator())->validate(ErrorEnvelope::schema(), $envelope))->toEqual($envelope)
        ->and($response->json('result.structuredContent'))->not->toHaveKeys(['state', 'data', 'saved']);
})->with(['2026-07-28', '2025-11-25']);

it('keeps unknown planned and malformed tools in the protocol error channel', function () {
    $token = McpReadRuntime::token($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    McpReadRuntime::call($token['access_token'], 'forms.create')
        ->assertBadRequest()->assertJsonPath('error.code', -32602);
    McpReadRuntime::request($token['access_token'], 'tools/call', ['name' => 'formy_get_context', 'arguments' => []])
        ->assertBadRequest()->assertJsonPath('error.code', -32602);
});

it('never falls back to raw SDK execution when the canonical handler is missing', function () {
    $token = McpReadRuntime::token($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    app()->offsetUnset(McpToolCallHandler::class);

    McpReadRuntime::request($token['access_token'])->assertOk()->assertJsonPath('result.tools', []);
    McpReadRuntime::call($token['access_token'], 'context.current')
        ->assertStatus(500)->assertJsonPath('error.code', -32603);
});

it('hides and denies adapters whose exact registered policy is missing', function () {
    $token = McpReadRuntime::token($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    app()->instance(McpOperationPolicies::class, new McpOperationPolicies());
    McpReadRuntime::request($token['access_token'])->assertOk()->assertJsonPath('result.tools', []);
    McpReadRuntime::call($token['access_token'], 'context.current')->assertBadRequest()->assertJsonPath('error.code', -32602);
});

it('rejects a different policy instance even when it declares the same operation', function () {
    $token = McpReadRuntime::token($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    $binding = app(App\Service\Mcp\Runtime\McpReadRegistry::class)->all()['context.current'];
    $policies = new McpOperationPolicies();
    $policies->register('context.current', new App\Service\Mcp\Runtime\McpReadPolicy(
        $binding->adapter,
        app(App\Service\Mcp\Schemas\SafeContractValidator::class),
        $binding->schema->requiresFields,
    ));
    app()->instance(McpOperationPolicies::class, $policies);
    McpReadRuntime::request($token['access_token'])->assertOk()->assertJsonPath('result.tools', []);
    McpReadRuntime::call($token['access_token'], 'context.current')->assertBadRequest()->assertJsonPath('error.code', -32602);
});

it('rejects duplicate runtime registration instead of replacing authority', function () {
    expect(fn () => McpRuntimeRegistration::register(app()))->toThrow(LogicException::class);
});

it('denies a policy-only context before invoking any live read adapter', function () {
    $view = Mockery::mock(App\Service\Mcp\Auth\McpPolicyContext::class);
    foreach (['actor', 'identifiers', 'grants', 'scopeCeiling', 'authorityFingerprint'] as $method) {
        $view->shouldNotReceive($method);
    }
    $binding = app(App\Service\Mcp\Runtime\McpReadRegistry::class)->all()['context.current'];
    try {
        $binding->policy->authorize($view, $binding->operation, []);
        test()->fail('A policy-only context cannot authorize a live read.');
    } catch (App\Service\Mcp\Auth\McpOAuthException $exception) {
        expect($exception->error)->toBe('access_denied')->and($exception->status)->toBe(403);
    }
    foreach (['discoverable', 'authorize', 'read'] as $method) {
        expect((new ReflectionMethod(App\Service\Mcp\Runtime\McpReadAdapter::class, $method))->getParameters()[0]->getType()->getName())
            ->toBe(McpCredentialContext::class);
    }
});

it('does not admit a policy-only view injected into the HTTP credential attribute', function () {
    $token = McpReadRuntime::token($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    $view = Mockery::mock(App\Service\Mcp\Auth\McpPolicyContext::class);
    app()->instance(Tests\Mcp\Fixtures\ReadRuntimeProbe::class, new Tests\Mcp\Fixtures\ReadRuntimeProbe(static function ($request) use ($view): void {
        $request->attributes->set(McpCredentialContext::REQUEST_ATTRIBUTE, $view);
    }));
    Illuminate\Support\Facades\Route::getRoutes()->getByName('mcp.resource')->middleware(Tests\Mcp\Fixtures\ReadRuntimeProbe::class);
    $response = McpReadRuntime::call($token['access_token'], 'context.current')
        ->assertUnauthorized()->assertJsonPath('error', 'invalid_token');
    expect($response->headers->get('WWW-Authenticate'))->toContain('resource_metadata=');
});

it('requires the real bearer and keeps browser PAT or absent credentials out', function () {
    [$user, $jwt] = McpOAuth::login();
    foreach (['', $jwt, $user->createToken('runtime-negative', ['*'])->plainTextToken] as $credential) {
        $response = McpReadRuntime::request($credential)->assertUnauthorized();
        expect($response->headers->get('WWW-Authenticate'))->toContain('resource_metadata=', '/.well-known/oauth-protected-resource/mcp')
            ->and($response->headers->get('Cache-Control'))->toContain('no-store');
    }
});

it('enforces revocation and the production flag on subsequent requests', function () {
    $token = McpReadRuntime::token($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    McpReadRuntime::call($token['access_token'], 'context.current')->assertOk();
    app(McpRevocationService::class)->connection($token['connection_id']);
    McpReadRuntime::call($token['access_token'], 'context.current')->assertUnauthorized();
    config(['mcp.formy.enabled' => false]);
    McpReadRuntime::request($token['access_token'])->assertNotFound();
});

it('applies scope attenuation to both discovery and returned effective context grants', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $token = McpReadRuntime::token($user, [
        'account_grants' => ['context.read'],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['workspaces.read'], 'forms' => null]],
    ]);
    $tokens = McpOAuth::refresh($token['client'], $token['refresh_token'], ['scope' => 'mcp:use context.read'])
        ->assertOk()->json();
    $catalog = McpReadRuntime::request($tokens['access_token'])->assertOk();
    expect(array_column($catalog->json('result.tools'), 'name'))->toBe(['formy_get_context']);
    McpReadRuntime::call($tokens['access_token'], 'context.current')
        ->assertOk()->assertJsonPath('result.structuredContent.data.workspaces', []);
    McpReadRuntime::call($tokens['access_token'], 'workspaces.read', (object) ['limit' => 1, 'cursor' => null])
        ->assertOk()->assertJsonPath('result.isError', true);
});

it('preserves a real in-dispatch scope denial as HTTP without retaining its response on the next call', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $token = McpReadRuntime::token($user, [
        'account_grants' => [],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['workspaces.read'], 'forms' => null]],
    ]);
    $denied = McpReadRuntime::call($token['access_token'], 'context.current')
        ->assertForbidden()->assertJsonPath('error', 'insufficient_scope');
    expect($denied->json())->not->toHaveKeys(['result', 'structuredContent'])
        ->and($denied->headers->get('Cache-Control'))->toContain('no-store');
    McpReadRuntime::call($token['access_token'], 'workspaces.read', (object) ['limit' => 1, 'cursor' => null])
        ->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.data.items.0.workspace_id', $workspace->id);
});

it('binds catalogue continuations to live identity complete descriptors and page size', function () {
    app()->instance(App\Service\Mcp\Transport\McpTransportLimits::class, new App\Service\Mcp\Transport\McpTransportLimits(defaultPageSize: 1));
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $selection = [
        'account_grants' => ['context.read'],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['workspaces.read'], 'forms' => null]],
    ];
    $token = McpReadRuntime::token($user, $selection);
    $catalog = McpReadRuntime::request($token['access_token'])->assertOk();
    $cursor = $catalog->json('result.nextCursor');
    expect($cursor)->toBeString();
    McpReadRuntime::request($token['access_token'], params: ['cursor' => $cursor])
        ->assertOk()->assertJsonPath('result.tools.0.name', 'formy_list_workspaces');
    McpReadRuntime::request($token['access_token'], params: ['cursor' => $cursor, 'per_page' => 2])
        ->assertBadRequest()->assertJsonPath('error.code', -32602);
    $other = McpReadRuntime::token($user, $selection);
    McpReadRuntime::request($other['access_token'], params: ['cursor' => $cursor])
        ->assertBadRequest()->assertJsonPath('error.code', -32602);
    $otherUser = $this->createUser();
    $workspace->users()->attach($otherUser->id, ['role' => 'admin']);
    $foreign = McpReadRuntime::token($otherUser, $selection);
    McpReadRuntime::request($foreign['access_token'], params: ['cursor' => $cursor])
        ->assertBadRequest()->assertJsonPath('error.code', -32602);
    $old = app(App\Service\Mcp\Transport\McpCatalogCursor::class)->encode(1);
    McpReadRuntime::request($token['access_token'], params: ['cursor' => $old])
        ->assertBadRequest()->assertJsonPath('error.code', -32602);
});

it('rejects post-consent role removal instead of serving a stale catalogue or page', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $token = McpReadRuntime::token($user, [
        'account_grants' => ['context.read'],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['workspaces.read'], 'forms' => null]],
    ]);
    McpReadRuntime::request($token['access_token'])->assertOk();
    $workspace->users()->detach($user->id);
    McpReadRuntime::request($token['access_token'])->assertUnauthorized();
    McpReadRuntime::call($token['access_token'], 'workspaces.read', (object) ['limit' => 1, 'cursor' => null])->assertUnauthorized();
});

it('retains Origin and method checks without treating a legacy session header as authority', function () {
    $token = McpReadRuntime::token($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    McpReadRuntime::request($token['access_token'], headers: ['HTTP_ORIGIN' => 'https://foreign.example.test'])
        ->assertForbidden()->assertHeaderMissing('Access-Control-Allow-Origin');
    McpReadRuntime::request($token['access_token'], headers: ['HTTP_MCP_SESSION_ID' => 'foreign-session'])
        ->assertOk()->assertHeaderMissing('Mcp-Session-Id');
    McpReadRuntime::request('', headers: ['HTTP_MCP_SESSION_ID' => 'foreign-session'])
        ->assertUnauthorized();
    McpReadRuntime::request($token['access_token'], headers: ['HTTP_MCP_METHOD' => 'tools/call'])
        ->assertBadRequest();
});

it('keeps pagination unavailable without the dedicated cursor key instead of choosing a fallback', function () {
    app()->offsetUnset(App\Service\Mcp\Runtime\McpReadRegistry::class);
    app()->offsetUnset(McpToolCallHandler::class);
    app()->offsetUnset(App\Service\Mcp\Schemas\CursorCodec::class);
    app()->instance(McpOperationPolicies::class, new McpOperationPolicies());
    McpRuntimeRegistration::register(app());
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $token = McpReadRuntime::token($user, [
        'account_grants' => ['context.read'],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['workspaces.read'], 'forms' => null]],
    ]);
    $catalog = McpReadRuntime::request($token['access_token'])->assertOk();
    expect(array_column($catalog->json('result.tools'), 'name'))->toBe(['formy_get_context']);
    McpReadRuntime::call($token['access_token'], 'workspaces.read', (object) ['limit' => 1, 'cursor' => null])
        ->assertBadRequest()->assertJsonPath('error.code', -32602);
});

it('keeps a missing executable schema undiscoverable and unavailable on direct call', function () {
    $schemas = app(App\Service\Mcp\Schemas\OperationSchemaRegistry::class);
    $remaining = $schemas->all();
    unset($remaining['context.current']);
    (new ReflectionProperty($schemas, 'schemas'))->setValue($schemas, $remaining);
    app()->offsetUnset(App\Service\Mcp\Runtime\McpReadRegistry::class);
    app()->offsetUnset(McpToolCallHandler::class);
    app()->instance(McpOperationPolicies::class, new McpOperationPolicies());
    McpRuntimeRegistration::register(app());
    $token = McpReadRuntime::token($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    McpReadRuntime::request($token['access_token'])->assertOk()->assertJsonPath('result.tools', []);
    McpReadRuntime::call($token['access_token'], 'context.current')->assertBadRequest()->assertJsonPath('error.code', -32602);
});

it('bounds the complete enriched catalog response without leaking a partially serialized result', function () {
    app()->instance(App\Service\Mcp\Runtime\McpRuntimeLimits::class, new App\Service\Mcp\Runtime\McpRuntimeLimits(maxResponseBytes: 1024));
    $token = McpReadRuntime::token($this->createUser(), ['account_grants' => ['context.read'], 'workspaces' => []]);
    $response = McpReadRuntime::request($token['access_token'])->assertStatus(500)->assertJsonPath('error.code', -32603);
    expect(strlen($response->getContent()))->toBeLessThanOrEqual(1024)
        ->and($response->json())->not->toHaveKey('result')
        ->and($response->headers->get('Cache-Control'))->toContain('no-store');
});

it('paginates by the complete SDK byte budget without dropping or repeating descriptors', function (string $version) {
    app()->instance(App\Service\Mcp\Transport\McpTransportLimits::class, new App\Service\Mcp\Transport\McpTransportLimits(defaultPageSize: 1));
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $token = McpReadRuntime::token($user, [
        'account_grants' => ['context.read'],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['workspaces.read'], 'forms' => null]],
    ]);
    $first = McpReadRuntime::request($token['access_token'], version: $version)->assertOk();
    $second = McpReadRuntime::request($token['access_token'], params: ['cursor' => $first->json('result.nextCursor')], version: $version)->assertOk();
    $bytes = max(strlen($first->getContent()), strlen($second->getContent()));
    expect($bytes)->toBeGreaterThanOrEqual(1024);

    app()->instance(App\Service\Mcp\Transport\McpTransportLimits::class, new App\Service\Mcp\Transport\McpTransportLimits(defaultPageSize: 2));
    app()->instance(App\Service\Mcp\Runtime\McpRuntimeLimits::class, new App\Service\Mcp\Runtime\McpRuntimeLimits(maxResponseBytes: $bytes));
    Illuminate\Support\Facades\Route::getRoutes()->getByName('mcp.resource')->flushController();
    $boundedFirst = McpReadRuntime::request($token['access_token'], version: $version)->assertOk()->assertJsonCount(1, 'result.tools');
    $cursor = $boundedFirst->json('result.nextCursor');
    expect($cursor)->toBeString()
        ->and(app(App\Service\Mcp\Transport\McpCatalogCursor::class)->decode($cursor))->toBe(1);
    $boundedSecond = McpReadRuntime::request($token['access_token'], params: ['cursor' => $cursor], version: $version)
        ->assertOk()->assertJsonCount(1, 'result.tools')->assertJsonMissingPath('result.nextCursor');
    expect($boundedFirst->json('result.tools'))->toBe($first->json('result.tools'))
        ->and($boundedSecond->json('result.tools'))->toBe($second->json('result.tools'))
        ->and(strlen($boundedFirst->getContent()))->toBeLessThanOrEqual($bytes)
        ->and(strlen($boundedSecond->getContent()))->toBeLessThanOrEqual($bytes)
        ->and($boundedFirst->headers->get('Cache-Control'))->toContain('no-store');
    if ($version === '2026-07-28') {
        $boundedFirst->assertJsonPath('result.resultType', 'complete')->assertJsonPath('result.ttlMs', 0);
    } else {
        expect($boundedFirst->json('result'))->not->toHaveKeys(['resultType', '_meta', 'ttlMs']);
    }
})->with(['2026-07-28', '2025-11-25', '2025-06-18']);

it('invalidates catalog continuations when the configured wire byte budget changes', function () {
    app()->instance(App\Service\Mcp\Transport\McpTransportLimits::class, new App\Service\Mcp\Transport\McpTransportLimits(defaultPageSize: 1));
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $token = McpReadRuntime::token($user, [
        'account_grants' => ['context.read'],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['workspaces.read'], 'forms' => null]],
    ]);
    $cursor = McpReadRuntime::request($token['access_token'])->assertOk()->json('result.nextCursor');
    app()->instance(App\Service\Mcp\Runtime\McpRuntimeLimits::class, new App\Service\Mcp\Runtime\McpRuntimeLimits(maxResponseBytes: 262143));
    Illuminate\Support\Facades\Route::getRoutes()->getByName('mcp.resource')->flushController();

    McpReadRuntime::request($token['access_token'], params: ['cursor' => $cursor])
        ->assertBadRequest()->assertJsonPath('error.code', -32602);
});

it('accepts the exact complete tool response byte ceiling and rejects one byte less', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $other = $this->createUserWorkspace($user);
    $token = McpReadRuntime::token($user, [
        'account_grants' => ['context.read'],
        'workspaces' => [
            ['workspace_id' => $workspace->id, 'grants' => ['forms.metadata.read', 'workspaces.read'], 'forms' => null],
            ['workspace_id' => $other->id, 'grants' => ['forms.metadata.read', 'workspaces.read'], 'forms' => null],
        ],
    ]);
    $first = McpReadRuntime::call($token['access_token'], 'context.current')->assertOk()->assertJsonPath('result.isError', false);
    $bytes = strlen($first->getContent());
    expect($bytes)->toBeGreaterThan(1024);
    app()->instance(App\Service\Mcp\Runtime\McpRuntimeLimits::class, new App\Service\Mcp\Runtime\McpRuntimeLimits(maxResponseBytes: $bytes));
    Illuminate\Support\Facades\Route::getRoutes()->getByName('mcp.resource')->flushController();
    $exact = McpReadRuntime::call($token['access_token'], 'context.current')->assertOk();
    expect($exact->getContent())->toBe($first->getContent());
    app()->instance(App\Service\Mcp\Runtime\McpRuntimeLimits::class, new App\Service\Mcp\Runtime\McpRuntimeLimits(maxResponseBytes: $bytes - 1));
    Illuminate\Support\Facades\Route::getRoutes()->getByName('mcp.resource')->flushController();
    $excess = McpReadRuntime::call($token['access_token'], 'context.current')
        ->assertStatus(500)->assertJsonPath('error.code', -32603);
    expect(strlen($excess->getContent()))->toBeLessThanOrEqual($bytes - 1)
        ->and($excess->json())->not->toHaveKey('result');
});

it('reads only explicitly whole-workspace granted names and roles with bound keyset cursors', function () {
    $user = $this->createUser();
    $workspaces = [$this->createUserWorkspace($user), $this->createUserWorkspace($user), $this->createUserWorkspace($user)];
    $selection = ['account_grants' => [], 'workspaces' => array_map(static fn ($workspace) => [
        'workspace_id' => $workspace->id, 'grants' => ['workspaces.read'], 'forms' => null,
    ], array_slice($workspaces, 0, 2))];
    $token = McpReadRuntime::token($user, $selection);
    $page = McpReadRuntime::call($token['access_token'], 'workspaces.read', (object) ['limit' => 1, 'cursor' => null])
        ->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.data.items.0.workspace_id', $workspaces[0]->id);
    $cursor = $page->json('result.structuredContent.data.next_cursor');
    expect($cursor)->toBeString();
    McpReadRuntime::call($token['access_token'], 'workspaces.read', (object) ['limit' => 1, 'cursor' => $cursor])
        ->assertOk()->assertJsonPath('result.structuredContent.data.items.0.workspace_id', $workspaces[1]->id)
        ->assertJsonPath('result.structuredContent.data.next_cursor', null);
    McpReadRuntime::call($token['access_token'], 'workspaces.read', (object) ['limit' => 2, 'cursor' => $cursor])
        ->assertOk()->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'invalid_cursor');
    $other = McpReadRuntime::token($user, $selection);
    McpReadRuntime::call($other['access_token'], 'workspaces.read', (object) ['limit' => 1, 'cursor' => $cursor])
        ->assertOk()->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'invalid_cursor');
});
