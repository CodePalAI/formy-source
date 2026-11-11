<?php

use App\Models\Mcp\McpAuthorizationRequest;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpConsent;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Contracts\Grant;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Laravel\Passport\Passport;
use Tests\Helpers\McpOAuth;

beforeEach(fn () => McpOAuth::configure());

it('issues real PKCE credentials to a dedicated per-consent subject and validates the persisted recipient', function () {
    [$user, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    $response = McpOAuth::resource($tokens['access_token'])->assertOk();
    $identity = $response->json('identity');
    expect($identity['user_id'])->toBe($user->id)
        ->and($identity['principal_id'])->not->toBe((string) $user->id)
        ->and($identity['connection_id'])->toBe($tokens['connection_id'])
        ->and($tokens['expires_in'])->toBeLessThanOrEqual(300)->toBeGreaterThan(0)
        ->and($tokens['resource'])->toBe(config('mcp.formy.resource_url'))
        ->and($response->json('provider'))->toBe(McpOAuthPrincipal::PROVIDER)
        ->and($response->json('principal_is_guard_user'))->toBeTrue()
        ->and($response->json('token_scopes'))->toBe(['account.read', 'mcp:use'])
        ->and(McpOAuthClient::query()->find($client['client_id'])->provider)->toBe(McpOAuthPrincipal::PROVIDER)
        ->and(Schema::hasTable('oauth_access_tokens'))->toBeFalse();
    $claims = json_decode(base64_decode(strtr(explode('.', $tokens['access_token'])[1], '-_', '+/')), true);
    $header = json_decode(base64_decode(strtr(explode('.', $tokens['access_token'])[0], '-_', '+/')), true);
    expect($header)->toBe(['typ' => 'at+jwt', 'alg' => 'RS256'])
        ->and($claims['aud'])->toBe(config('mcp.formy.resource_url'))
        ->and($claims['iss'])->toBe(config('mcp.authorization_server'))
        ->and($claims['client_id'])->toBe($client['client_id'])
        ->and($claims['scope'])->toBe($tokens['scope'])
        ->and($claims['iat'])->toBeInt()
        ->and($claims['nbf'])->toBeInt()
        ->and($claims['exp'])->toBeInt()
        ->and($claims)->not->toHaveKey('scopes')
        ->and($claims['sub'])->toBe($identity['principal_id'])
        ->and(app('request')->attributes->has(McpCredentialContext::REQUEST_ATTRIBUTE))->toBeFalse();
});

it('publishes canonical discovery without host reflection or unsupported registration claims', function () {
    $metadata = $this->getJson('/.well-known/oauth-authorization-server', ['Host' => 'attacker.example.test'])->assertOk();
    $metadata->assertJsonPath('issuer', 'https://formy-mcp.example.test')
        ->assertJsonPath('authorization_endpoint', 'https://formy-mcp.example.test/mcp/oauth/authorize')
        ->assertJsonPath('code_challenge_methods_supported', ['S256']);
    expect($metadata->json())->not->toHaveKeys(['registration_endpoint', 'client_id_metadata_document_supported'])
        ->and($metadata->json('scopes_supported'))->toHaveCount(count(Grant::cases()) + 1)
        ->and($metadata->headers->get('Cache-Control'))->toContain('no-store');
    $this->getJson('/.well-known/oauth-protected-resource/mcp')->assertOk()->assertJsonPath('resource', config('mcp.formy.resource_url'));
    $this->getJson('/.well-known/oauth-protected-resource/not-mcp')->assertNotFound();
});

it('keeps every plan eligible to connect without changing PAT gates or User token traits', function () {
    [$user, $browser] = McpOAuth::login();
    expect($user->is_pro)->toBeFalse()
        ->and(class_uses_recursive($user))->toContain(Laravel\Sanctum\HasApiTokens::class)
        ->not->toContain(Laravel\Passport\HasApiTokens::class);
    McpOAuth::tokens(McpOAuth::client(), $browser);
    expect(McpConnection::query()->where('user_id', $user->id)->count())->toBe(1);
});

it('rejects browser JWT PAT cookie-only and local-actor credentials at the resource boundary', function () {
    [$user, $browser] = McpOAuth::login();
    $pat = $user->createToken('Synthetic PAT', ['*'])->plainTextToken;
    config(['formy.actor_provider' => 'local']);
    foreach ([$browser, $pat, ''] as $credential) {
        McpOAuth::resource($credential)->assertUnauthorized()
            ->assertHeader('WWW-Authenticate', 'Bearer resource_metadata="https://formy-mcp.example.test/.well-known/oauth-protected-resource/mcp", error="invalid_token"');
    }
    McpOAuth::resetAuth();
    $this->withCookie(Passport::cookie(), 'synthetic-cookie')
        ->postJson('/__tests/mcp-oauth-resource', [], ['Authorization' => ''])->assertUnauthorized();
});

it('does not admit MCP credentials to browser JWT routes or browser-only connection authority', function () {
    [$user, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    McpOAuth::resetAuth();
    $this->getJson('/user', ['Authorization' => 'Bearer '.$tokens['access_token']])->assertUnauthorized();
    McpOAuth::browser($tokens['access_token'], 'GET', '/mcp/connections')->assertJsonPath('error', 'access_denied')->assertUnauthorized();
    McpOAuth::browser($user->createToken('PAT')->plainTextToken, 'GET', '/mcp/connections')->assertUnauthorized();
});

it('requires S256 exact redirect and the canonical resource before storing any request', function (array $changes, string $error) {
    $client = McpOAuth::client();
    $params = [
        'client_id' => $client['client_id'], 'redirect_uri' => $client['redirect_uris'][0],
        'response_type' => 'code', 'scope' => 'mcp:use account.read', 'state' => 'synthetic-state',
        'resource' => config('mcp.formy.resource_url'), 'code_challenge' => str_repeat('a', 43), 'code_challenge_method' => 'S256',
        ...$changes,
    ];
    $this->getJson('/mcp/oauth/authorize?'.http_build_query($params))
        ->assertStatus($error === 'invalid_client' ? 401 : 400)->assertJsonPath('error', $error);
    $this->assertDatabaseCount('mcp_authorization_requests', 0);
})->with([
    [['code_challenge_method' => 'plain'], 'invalid_request'],
    [['code_challenge_method' => ''], 'invalid_request'],
    [['code_challenge' => ''], 'invalid_request'],
    [['redirect_uri' => 'https://attacker.example.test/callback'], 'invalid_client'],
    [['resource' => 'https://attacker.example.test/mcp'], 'invalid_target'],
    [['resource' => ['https://formy-mcp.example.test/mcp']], 'invalid_request'],
    [['scope' => 'mcp:use *'], 'invalid_scope'],
    [['response_type' => 'token'], 'invalid_request'],
]);

it('defaults an omitted scope and resource to the client grant and the one protected resource', function (array $changes) {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $code = McpOAuth::code($client, $browser, [], $changes);
    $stored = McpAuthorizationRequest::query()->findOrFail($code['request_id'])->parameters['request'];
    expect($stored['resource'])->toBe(config('mcp.formy.resource_url'))
        ->and(explode(' ', $stored['scope']))->toBe(McpOAuthClient::query()->findOrFail($client['client_id'])->scopes);

    $tokens = McpOAuth::formPost('/mcp/oauth/token', [
        'grant_type' => 'authorization_code', 'client_id' => $client['client_id'],
        'redirect_uri' => $code['params']['redirect_uri'], 'code' => $code['code'], 'code_verifier' => $code['verifier'],
    ])->assertOk()->json();
    expect($tokens['resource'])->toBe(config('mcp.formy.resource_url'))
        ->and(explode(' ', $tokens['scope']))->toEqualCanonicalizing(['mcp:use', 'account.read']);
    McpOAuth::resource($tokens['access_token'])->assertOk();
})->with([
    'both omitted' => [['scope' => null, 'resource' => null]],
    'empty scope' => [['scope' => '']],
]);

it('ignores unrecognized authorization parameters instead of rejecting the request', function () {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $code = McpOAuth::code($client, $browser, [], [
        'prompt' => 'consent', 'nonce' => 'synthetic-nonce', 'ui_locales' => 'he', 'claims' => '{"id_token":{"auth_time":null}}',
    ]);
    expect(McpAuthorizationRequest::query()->findOrFail($code['request_id'])->parameters['request'])
        ->not->toHaveKeys(['prompt', 'nonce', 'ui_locales', 'claims']);

    $tokens = McpOAuth::formPost('/mcp/oauth/token', [
        'grant_type' => 'authorization_code', 'client_id' => $client['client_id'],
        'redirect_uri' => $code['params']['redirect_uri'], 'code' => $code['code'], 'code_verifier' => $code['verifier'],
    ])->assertOk()->json();
    McpOAuth::resource($tokens['access_token'])->assertOk();
});

it('keeps registration controlled and never fetches URL client identifiers or supplied metadata', function () {
    Http::preventStrayRequests();
    $this->postJson('/mcp/oauth/register', ['client_id' => 'http://169.254.169.254/latest/meta-data'])->assertNotFound();
    config(['mcp.formy.oauth.registration_enabled' => true]);
    $metadata = [
        'client_name' => 'Synthetic DCR', 'redirect_uris' => ['https://client.example.test/callback'],
        'token_endpoint_auth_method' => 'none', 'application_type' => 'web',
        'grant_types' => ['authorization_code', 'refresh_token'], 'response_types' => ['code'],
    ];
    $response = $this->postJson('/mcp/oauth/register', $metadata)->assertCreated();
    expect($response->json())->not->toHaveKey('client_secret');
    $this->postJson('/mcp/oauth/register', [...$metadata, 'logo_uri' => 'http://169.254.169.254/'])->assertBadRequest();
    $this->postJson('/mcp/oauth/register', [...$metadata, 'redirect_uris' => ['https://evil.example.test/callback']])->assertBadRequest();
    Http::assertNothingSent();
});

it('uses an immutable consent snapshot and returns no credentials in connection summaries', function () {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    $summary = McpOAuth::browser($browser, 'GET', '/mcp/connections/'.$tokens['connection_id'])->assertOk();
    expect($summary->json())->toHaveKeys(['id', 'client', 'authority', 'consent_version'])
        ->not->toHaveKeys(['access_token', 'refresh_token', 'secret', 'parameters', 'actor_security_stamp']);
    $consent = McpConsent::query()->firstOrFail();
    expect(fn () => $consent->update(['authority' => []]))->toThrow(LogicException::class);
});
