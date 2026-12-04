<?php

use App\Models\Mcp\Clients\McpClientMetadataVersion;
use App\Models\Mcp\McpOAuthClient;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use App\Service\Mcp\Clients\McpClientProfile;
use App\Service\Mcp\Clients\McpClientProfiles;
use App\Service\Mcp\Clients\McpClientRegistrationMode;
use App\Service\Mcp\Clients\McpProfileClientRegistration;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpReadRuntime;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpReadRuntime::configure();
    app()->instance(McpClientProfiles::class, new McpClientProfiles([
        new McpClientProfile('managed-flow', 'web', ['https://client.example.com/callback'], dynamic: true),
        new McpClientProfile('managed-basic', 'web', ['https://client.example.com/basic'], 'client_secret_basic'),
        new McpClientProfile('managed-post', 'web', ['https://client.example.com/post'], 'client_secret_post'),
        new McpClientProfile('managed-ip-native', 'native', ['http://127.0.0.1:33418'], dynamic: true),
        new McpClientProfile('managed-local-flex', 'native', ['http://localhost/callback'], localhostPorts: true),
        new McpClientProfile('managed-local-fixed', 'native', ['http://localhost:8787/callback'], dynamic: true),
        new McpClientProfile('managed-scoped', 'native', ['http://127.0.0.1/scoped'], dynamic: true, scopeCeiling: ['mcp:use', 'context.read']),
    ]));
    McpOAuth::publishProfiles();
});

function managedFlowClient(
    string $profileId = 'managed-flow',
    McpClientRegistrationMode $mode = McpClientRegistrationMode::PreRegistered,
): array {
    $profile = app(McpClientProfiles::class)->get($profileId);

    return app(McpProfileClientRegistration::class)->register((object) [
        'client_name' => 'Unverified managed qualification client',
        'redirect_uris' => $profile->redirectUris,
        'token_endpoint_auth_method' => $profile->tokenEndpointAuthMethod,
        'grant_types' => ['authorization_code', 'refresh_token'],
        'response_types' => ['code'],
    ], $mode, $mode === McpClientRegistrationMode::Dynamic ? null : $profileId);
}

it('uses a new frozen managed UUID client through real PKCE refresh and the guarded SDK', function (McpClientRegistrationMode $mode) {
    [$user, $browser] = McpOAuth::login();
    $client = managedFlowClient(mode: $mode);
    $stored = McpOAuthClient::query()->findOrFail($client['client_id']);
    $tokens = McpOAuth::tokens(
        $client,
        $browser,
        ['account_grants' => ['context.read'], 'workspaces' => []],
        ['scope' => 'mcp:use context.read']
    );
    $context = McpOAuth::context($tokens['access_token']);
    $claims = json_decode(base64_decode(strtr(explode('.', $tokens['access_token'])[1], '-_', '+/')), true, 16, JSON_THROW_ON_ERROR);
    expect($stored->protocol_client_id)->toBe($stored->id)
        ->and(McpClientMetadataVersion::query()->findOrFail($stored->id)->registration_mode)->toBe($mode->value)
        ->and($claims['aud'])->toBe(config('mcp.formy.resource_url'))
        ->and($claims['client_id'])->toBe($stored->protocol_client_id)
        ->and($claims['iss'])->toBe(config('mcp.authorization_server'))
        ->and($context->identifiers()['client_id'])->toBe($stored->id)
        ->and($claims['sub'])->not->toBe((string) $user->id);
    app(McpClientIdentifiers::class)->assertCurrent($stored);
    $response = McpReadRuntime::call($tokens['access_token'], 'context.current')->assertOk()
        ->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.data.client_id', $stored->id)
        ->assertJsonPath('result.structuredContent.data.user_id', $user->id);
    expect($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and($response->getContent())->not->toContain($tokens['access_token'], $tokens['refresh_token'], $browser, $user->email);
    $refreshed = McpOAuth::refresh($client, $tokens['refresh_token'])->assertOk()->json();
    McpReadRuntime::call($tokens['access_token'], 'context.current')->assertUnauthorized();
    McpReadRuntime::call($refreshed['access_token'], 'context.current')->assertOk()
        ->assertJsonPath('result.structuredContent.data.connection_id', $tokens['connection_id']);
})->with([McpClientRegistrationMode::PreRegistered, McpClientRegistrationMode::Dynamic]);

it('keeps native IP port flexibility distinct from exact code exchange redirect binding', function () {
    [, $browser] = McpOAuth::login();
    $client = managedFlowClient('managed-ip-native', McpClientRegistrationMode::Dynamic);
    $code = McpOAuth::code(
        $client,
        $browser,
        ['account_grants' => ['context.read'], 'workspaces' => []],
        ['scope' => 'mcp:use context.read', 'redirect_uri' => 'http://127.0.0.1:53847']
    );
    McpOAuth::exchange($client, $code, ['redirect_uri' => 'http://127.0.0.1:53848'])->assertBadRequest();
    $tokens = McpOAuth::exchange($client, $code)->assertOk()->json();
    McpReadRuntime::call($tokens['access_token'], 'context.current')->assertOk()->assertJsonPath('result.isError', false);
    expect($client)->not->toHaveKey('client_secret');
});

it('does not consume a managed client code on wrong recipient or PKCE input', function () {
    [, $browser] = McpOAuth::login();
    $client = managedFlowClient();
    $code = McpOAuth::code(
        $client,
        $browser,
        ['account_grants' => ['context.read'], 'workspaces' => []],
        ['scope' => 'mcp:use context.read']
    );
    McpOAuth::exchange($client, $code, ['resource' => 'https://another.example.com/mcp'])
        ->assertBadRequest()->assertJsonPath('error', 'invalid_target');
    McpOAuth::exchange($client, $code, ['code_verifier' => str_repeat('x', 64)])
        ->assertBadRequest()->assertJsonPath('error', 'invalid_grant');
    $tokens = McpOAuth::exchange($client, $code)->assertOk()->json();
    McpReadRuntime::call($tokens['access_token'], 'context.current')->assertOk();
    McpOAuth::exchange($client, $code)->assertBadRequest();
});

it('does not exchange or refresh another managed client credential', function () {
    [, $browser] = McpOAuth::login();
    $first = managedFlowClient();
    $other = managedFlowClient();
    $code = McpOAuth::code(
        $first,
        $browser,
        ['account_grants' => ['context.read'], 'workspaces' => []],
        ['scope' => 'mcp:use context.read']
    );
    McpOAuth::exchange($other, $code)->assertBadRequest()->assertJsonPath('error', 'invalid_grant');
    $tokens = McpOAuth::exchange($first, $code)->assertOk()->json();
    McpOAuth::refresh($other, $tokens['refresh_token'])->assertBadRequest()->assertJsonPath('error', 'invalid_grant');
    $refreshed = McpOAuth::refresh($first, $tokens['refresh_token'])->assertOk()->json();
    McpReadRuntime::call($refreshed['access_token'], 'context.current')->assertOk()
        ->assertJsonPath('result.structuredContent.data.client_id', $first['client_id']);
});

it('requires the real managed confidential method and never emits its secret through the SDK', function (string $method) {
    [, $browser] = McpOAuth::login();
    $client = managedFlowClient($method === 'client_secret_basic' ? 'managed-basic' : 'managed-post');
    $code = McpOAuth::code(
        $client,
        $browser,
        ['account_grants' => ['context.read'], 'workspaces' => []],
        ['scope' => 'mcp:use context.read']
    );
    McpOAuth::exchange($client, $code)->assertUnauthorized();
    $body = [
        'grant_type' => 'authorization_code', 'resource' => config('mcp.formy.resource_url'),
        'redirect_uri' => $code['params']['redirect_uri'], 'code' => $code['code'], 'code_verifier' => $code['verifier'],
    ];
    $headers = $method === 'client_secret_basic'
        ? ['Authorization' => 'Basic '.base64_encode($client['client_id'].':'.$client['client_secret'])] : [];
    if ($method === 'client_secret_post') {
        $body += ['client_id' => $client['client_id'], 'client_secret' => $client['client_secret']];
    }
    $tokens = McpOAuth::formPost('/mcp/oauth/token', $body, $headers)->assertOk()->json();
    $response = McpReadRuntime::call($tokens['access_token'], 'context.current')->assertOk()
        ->assertJsonPath('result.isError', false);
    expect($response->getContent())->not->toContain($client['client_secret'], $tokens['access_token'], $tokens['refresh_token']);
    expect(json_encode(McpClientMetadataVersion::query()->findOrFail($client['client_id'])->snapshot))
        ->not->toContain($client['client_secret']);
})->with(['client_secret_basic', 'client_secret_post']);

it('returns the real resource challenge after operator revocation of a managed client', function () {
    [, $browser] = McpOAuth::login();
    $client = managedFlowClient();
    $tokens = McpOAuth::tokens(
        $client,
        $browser,
        ['account_grants' => ['context.read'], 'workspaces' => []],
        ['scope' => 'mcp:use context.read']
    );
    McpOAuthClient::query()->findOrFail($client['client_id'])->forceFill(['revoked' => true])->save();
    $response = McpReadRuntime::call($tokens['access_token'], 'context.current')->assertUnauthorized()
        ->assertJsonPath('error', 'invalid_token');
    expect($response->headers->get('WWW-Authenticate'))->toContain('resource_metadata=')
        ->and($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and($response->json())->not->toHaveKeys(['result', 'structuredContent']);
});

it('limits managed localhost flexibility to the reviewed profile and still binds the exact original code callback', function (string $profile, string $redirect) {
    [, $browser] = McpOAuth::login();
    $client = managedFlowClient($profile);
    $code = McpOAuth::code($client, $browser, params: ['redirect_uri' => $redirect]);
    McpOAuth::exchange($client, $code, ['redirect_uri' => str_replace('/callback', '/different', $redirect)])->assertBadRequest();
    $tokens = McpOAuth::exchange($client, $code)->assertOk()->json();
    McpReadRuntime::request($tokens['access_token'])->assertOk();
})->with([
    ['managed-local-flex', 'http://localhost:59384/callback'],
    ['managed-local-fixed', 'http://localhost:8787/callback'],
]);

it('never grants localhost privileges to a legacy registration with a matching profile name', function () {
    $client = McpOAuth::client();
    $stored = McpOAuthClient::query()->findOrFail($client['client_id']);
    $stored->forceFill([
        'registration_profile' => 'managed-local-flex', 'application_type' => 'native',
        'redirect_uris' => ['http://localhost/callback'],
    ])->save();
    expect(app(McpClientIdentifiers::class)->allowsNativeLocalhost($stored, 'http://localhost:59384/callback'))->toBeFalse();
});

it('uses the managed DCR ceiling and actual response scope without falling back to a wider legacy profile', function () {
    config(['mcp.formy.oauth.registration_enabled' => true]);
    $metadata = [
        'client_name' => 'Scoped native client', 'redirect_uris' => ['http://127.0.0.1:45777/scoped'],
        'token_endpoint_auth_method' => 'none', 'application_type' => 'native',
        'grant_types' => ['authorization_code', 'refresh_token'], 'response_types' => ['code'],
        'scope' => 'mcp:use context.read',
    ];
    $client = $this->postJson('/mcp/oauth/register', $metadata)->assertCreated()->assertJsonPath('scope', 'mcp:use context.read')->json();
    expect(McpOAuthClient::query()->findOrFail($client['client_id'])->scopes)->toBe(['mcp:use', 'context.read']);
    foreach (['mcp:use account.read', 'mcp:use context.read context.read', 'mcp:use *'] as $scope) {
        $this->postJson('/mcp/oauth/register', [...$metadata, 'scope' => $scope])
            ->assertBadRequest()->assertJsonPath('error', 'invalid_client_metadata');
    }
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens($client, $browser, ['account_grants' => ['context.read'], 'workspaces' => []], ['scope' => 'mcp:use context.read']);
    McpReadRuntime::call($tokens['access_token'], 'context.current')->assertOk();
    McpOAuth::refresh($client, $tokens['refresh_token'], ['scope' => 'mcp:use context.read account.read'])->assertBadRequest();
});
