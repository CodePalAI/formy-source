<?php

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Service\Mcp\Contracts\Grant;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpReadRuntime;

beforeEach(function () {
    McpReadRuntime::configure();
    config(['mcp.formy.oauth.registration_enabled' => true]);
});

function dcrScopeMetadata(array $changes = []): array
{
    return [
        'client_name' => 'Formy independent SDK qualification',
        'redirect_uris' => ['http://127.0.0.1:44777/callback'],
        'token_endpoint_auth_method' => 'none',
        'application_type' => 'native',
        'grant_types' => ['authorization_code', 'refresh_token'],
        'response_types' => ['code'],
        ...$changes,
    ];
}

it('accepts the actual SDK registration scope as a narrower client ceiling only', function () {
    $scopes = ['mcp:use', 'context.read', 'forms.metadata.read'];
    config(['mcp.formy.oauth.registration_profiles.synthetic-native.scope_ceiling' => [...$scopes, 'workspaces.read']]);
    $response = $this->postJson('/mcp/oauth/register', dcrScopeMetadata(['scope' => implode(' ', $scopes)]))
        ->assertCreated()->assertJsonPath('scope', implode(' ', $scopes));
    $client = McpOAuthClient::query()->findOrFail($response->json('client_id'));

    expect($client->scopes)->toBe($scopes)
        ->and($client->registration_profile)->toBe('synthetic-native')
        ->and($response->json())->not->toHaveKey('client_secret')
        ->and($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and(McpConnection::query()->count())->toBe(0)
        ->and(McpOAuthPrincipal::query()->count())->toBe(0)
        ->and(McpAccessToken::query()->count())->toBe(0);
});

it('keeps the reviewed profile default when scope is omitted', function (bool $boundedProfile) {
    $expected = $boundedProfile
        ? ['mcp:use', 'context.read']
        : ['mcp:use', ...array_column(Grant::cases(), 'value')];
    if ($boundedProfile) {
        config(['mcp.formy.oauth.registration_profiles.synthetic-native.scope_ceiling' => $expected]);
    }
    $response = $this->postJson('/mcp/oauth/register', dcrScopeMetadata())
        ->assertCreated()->assertJsonPath('scope', implode(' ', $expected));

    expect(McpOAuthClient::query()->findOrFail($response->json('client_id'))->scopes)->toBe($expected);
})->with([false, true]);

it('rejects noncanonical unknown duplicate or profile-disallowed scope without creating a client', function (mixed $scope) {
    config(['mcp.formy.oauth.registration_profiles.synthetic-native.scope_ceiling' => ['mcp:use', 'context.read']]);
    $response = $this->postJson('/mcp/oauth/register', dcrScopeMetadata(['scope' => $scope]))
        ->assertBadRequest()->assertJsonPath('error', 'invalid_client_metadata');

    expect($response->getContent())->not->toContain('scope-canary')
        ->and($response->headers->get('Cache-Control'))->toContain('no-store');
    $this->assertDatabaseCount('mcp_oauth_clients', 0);
})->with([
    'null' => [null],
    'array' => [['mcp:use', 'context.read']],
    'integer' => [1],
    'boolean' => [true],
    'empty' => [''],
    'space' => [' '],
    'leading space' => [' mcp:use context.read'],
    'trailing space' => ['mcp:use context.read '],
    'double space' => ['mcp:use  context.read'],
    'tab' => ["mcp:use\tcontext.read"],
    'newline' => ["mcp:use context.read\n"],
    'carriage return' => ["mcp:use context.read\r"],
    'null byte' => ["mcp:use\0context.read"],
    'non-ASCII space' => ["mcp:use\u{00A0}context.read"],
    'duplicate grant' => ['mcp:use context.read context.read'],
    'duplicate transport' => ['mcp:use mcp:use'],
    'wrong case' => ['MCP:use context.read'],
    'wildcard' => ['mcp:use *'],
    'unknown scope' => ['mcp:use scope-canary'],
    'no transport' => ['context.read'],
    'outside profile' => ['mcp:use forms.delete'],
    'oversized' => ['mcp:use '.str_repeat('a', 4096)],
]);

it('fails closed on a malformed reviewed profile ceiling rather than using all scopes', function (mixed $ceiling) {
    config(['mcp.formy.oauth.registration_profiles.synthetic-native.scope_ceiling' => $ceiling]);
    $this->postJson('/mcp/oauth/register', dcrScopeMetadata(['scope' => 'mcp:use context.read']))
        ->assertStatus(503)->assertJsonPath('error', 'server_error');
    $this->assertDatabaseCount('mcp_oauth_clients', 0);
})->with([
    'null' => [null],
    'string' => ['mcp:use context.read'],
    'empty' => [[]],
    'associative' => [['transport' => 'mcp:use', 'read' => 'context.read']],
    'non-string' => [['mcp:use', 1]],
    'duplicate' => [['mcp:use', 'context.read', 'context.read']],
    'unknown' => [['mcp:use', 'profile-scope-canary']],
    'missing transport' => [['context.read']],
]);

it('never borrows another profile ceiling or relaxes redirect matching for a valid scope', function () {
    config([
        'mcp.formy.oauth.registration_profiles.synthetic-native.scope_ceiling' => ['mcp:use', 'context.read'],
        'mcp.formy.oauth.registration_profiles.synthetic-web.scope_ceiling' => ['mcp:use', 'forms.delete'],
    ]);
    $this->postJson('/mcp/oauth/register', dcrScopeMetadata(['scope' => 'mcp:use forms.delete']))
        ->assertBadRequest()->assertJsonPath('error', 'invalid_client_metadata');
    $this->postJson('/mcp/oauth/register', dcrScopeMetadata([
        'scope' => 'mcp:use context.read',
        'redirect_uris' => ['http://localhost:44777/callback'],
    ]))->assertBadRequest()->assertJsonPath('error', 'invalid_redirect_uri');
    $this->assertDatabaseCount('mcp_oauth_clients', 0);
});

it('applies the same explicit ceiling to operator pre-registration', function () {
    config(['mcp.formy.oauth.registration_profiles.synthetic-native.scope_ceiling' => ['mcp:use', 'context.read']]);
    $client = app(App\Service\Mcp\Auth\McpClientRegistration::class)->register(
        dcrScopeMetadata(['scope' => 'mcp:use']),
        profileId: 'synthetic-native',
    );

    expect($client['scope'])->toBe('mcp:use')
        ->and(McpOAuthClient::query()->findOrFail($client['client_id'])->scopes)->toBe(['mcp:use']);
});

it('enforces the registered ceiling through real PKCE issuance refresh and guarded reads', function () {
    [, $browser] = McpOAuth::login();
    config(['mcp.formy.oauth.registration_profiles.synthetic-native.scope_ceiling' => ['mcp:use', 'context.read', 'forms.metadata.read']]);
    $client = $this->postJson('/mcp/oauth/register', dcrScopeMetadata(['scope' => 'mcp:use context.read']))
        ->assertCreated()->json();
    $this->getJson('/mcp/oauth/authorize?'.http_build_query([
        'client_id' => $client['client_id'],
        'redirect_uri' => $client['redirect_uris'][0],
        'response_type' => 'code',
        'scope' => 'mcp:use forms.metadata.read',
        'state' => str_repeat('s', 40),
        'resource' => config('mcp.formy.resource_url'),
        'code_challenge' => 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
        'code_challenge_method' => 'S256',
    ]))->assertBadRequest()->assertJsonPath('error', 'invalid_scope');

    $tokens = McpOAuth::tokens($client, $browser, ['account_grants' => ['context.read'], 'workspaces' => []], [
        'scope' => 'mcp:use context.read',
    ]);
    McpReadRuntime::call($tokens['access_token'], 'context.current')
        ->assertOk()->assertJsonPath('result.isError', false);
    McpOAuth::refresh($client, $tokens['refresh_token'], ['scope' => 'mcp:use context.read forms.metadata.read'])
        ->assertBadRequest()->assertJsonPath('error', 'invalid_scope');
    $refreshed = McpOAuth::refresh($client, $tokens['refresh_token'])->assertOk()->json();
    McpReadRuntime::call($tokens['access_token'], 'context.current')->assertUnauthorized();
    McpReadRuntime::call($refreshed['access_token'], 'context.current')
        ->assertOk()->assertJsonPath('result.isError', false);
});

it('does not turn a registration scope into user consent or domain authority', function () {
    [, $browser] = McpOAuth::login();
    $client = $this->postJson('/mcp/oauth/register', dcrScopeMetadata(['scope' => 'mcp:use context.read']))
        ->assertCreated()->json();
    $tokens = McpOAuth::tokens($client, $browser, ['account_grants' => [], 'workspaces' => []], [
        'scope' => 'mcp:use context.read',
    ]);

    expect($tokens['scope'])->toBe('mcp:use');
    McpReadRuntime::call($tokens['access_token'], 'context.current')
        ->assertForbidden()->assertJsonPath('error', 'insufficient_scope');
});
