<?php

use App\Models\Mcp\McpOAuthClient;
use App\Service\Mcp\Auth\McpOAuthException;
use Illuminate\Support\Facades\Http;
use Tests\Helpers\McpOAuth;

beforeEach(fn () => McpOAuth::configure());

it('uses the registered confidential authentication method and returns its secret only once', function (string $method) {
    [, $browser] = McpOAuth::login();
    $host = $method === 'client_secret_basic' ? 'basic' : 'post';
    $client = McpOAuth::client([
        'redirect_uris' => ["https://{$host}.example.test/callback"],
        'token_endpoint_auth_method' => $method,
    ]);
    $model = McpOAuthClient::query()->findOrFail($client['client_id']);
    expect($client['client_secret'])->toBeString()->not->toBeEmpty()
        ->and($model->secret)->not->toBe($client['client_secret'])
        ->and($model->toArray())->not->toHaveKey('secret');
    $code = McpOAuth::code($client, $browser);
    McpOAuth::exchange($client, $code)->assertUnauthorized();
    $body = [
        'grant_type' => 'authorization_code', 'resource' => config('mcp.formy.resource_url'),
        'redirect_uri' => $code['params']['redirect_uri'], 'code' => $code['code'], 'code_verifier' => $code['verifier'],
    ];
    $basic = ['Authorization' => 'Basic '.base64_encode($client['client_id'].':'.$client['client_secret'])];
    $post = ['client_id' => $client['client_id'], 'client_secret' => $client['client_secret']];
    if ($method === 'client_secret_basic') {
        McpOAuth::formPost('/mcp/oauth/token', [...$body, ...$post])->assertUnauthorized();
        McpOAuth::formPost('/mcp/oauth/token', [...$body, 'client_id' => $client['client_id']], $basic)->assertUnauthorized();
        $tokens = McpOAuth::formPost('/mcp/oauth/token', $body, $basic)->assertOk()->json();
    } else {
        McpOAuth::formPost('/mcp/oauth/token', $body, $basic)->assertUnauthorized();
        McpOAuth::formPost('/mcp/oauth/token', [...$body, ...$post, 'client_secret' => 'wrong'])->assertUnauthorized();
        $tokens = McpOAuth::formPost('/mcp/oauth/token', [...$body, ...$post])->assertOk()->json();
    }
    McpOAuth::resource($tokens['access_token'])->assertOk();
    $model->update(['secret_expires_at' => now()->subSecond()]);
    McpOAuth::resource($tokens['access_token'])->assertUnauthorized();
})->with(['client_secret_basic', 'client_secret_post']);

it('never fabricates or accepts a secret for a public client', function () {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    expect($client)->not->toHaveKey('client_secret');
    $code = McpOAuth::code($client, $browser);
    McpOAuth::exchange($client, $code, ['client_secret' => 'invented'])->assertUnauthorized();
    McpOAuth::exchange($client, $code)->assertOk();
});

it('allows standards-defined native loopback ports without relaxing host path query or issuer binding', function (string $redirect) {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client([
        'redirect_uris' => ['http://127.0.0.1/callback', 'http://[::1]/callback'],
        'application_type' => 'native',
    ]);
    $code = McpOAuth::code($client, $browser, params: ['redirect_uri' => $redirect]);
    McpOAuth::exchange($client, $code, ['redirect_uri' => $redirect.'/changed'])->assertBadRequest();
    $tokens = McpOAuth::exchange($client, $code)->assertOk()->json();
    McpOAuth::resource($tokens['access_token'])->assertOk();
})->with(['http://127.0.0.1:53847/callback', 'http://[::1]:53848/callback']);

it('rejects unsafe or unreviewed registration metadata without any outbound request', function (array $override) {
    Http::preventStrayRequests();
    expect(fn () => McpOAuth::client($override))->toThrow(McpOAuthException::class);
    Http::assertNothingSent();
    $this->assertDatabaseCount('mcp_oauth_clients', 0);
})->with([
    [['redirect_uris' => ['http://client.example.test/callback']]],
    [['redirect_uris' => ['https://user:secret@client.example.test/callback']]],
    [['redirect_uris' => ['https://client.example.test/callback#fragment']]],
    [['redirect_uris' => ['https://*.example.test/callback']]],
    [['redirect_uris' => ['https://client.example.test/callback?state=hostile']]],
    [['redirect_uris' => ['https://client.example.test/callback?code=hostile']]],
    [['redirect_uris' => ['http://localhost:12345/callback'], 'application_type' => 'native']],
    [['redirect_uris' => ['http://127.0.0.2/callback'], 'application_type' => 'native']],
    [['client_name' => '<script>alert(1)</script>']],
    [['logo_uri' => 'http://169.254.169.254/latest/meta-data']],
    [['client_uri' => 'http://127.0.0.1/admin']],
    [['token_endpoint_auth_method' => 'private_key_jwt']],
    [['grant_types' => ['client_credentials', 'refresh_token']]],
]);

it('bounds reviewed profile and total registration counts in the database', function () {
    config(['mcp.formy.oauth.registration_profiles.synthetic-web.max_clients' => 1]);
    McpOAuth::client();
    expect(fn () => McpOAuth::client())->toThrow(McpOAuthException::class, 'registration_limit_exceeded');
    config([
        'mcp.formy.oauth.registration_profiles.synthetic-web.max_clients' => 2,
        'mcp.formy.oauth.max_registered_clients' => 1,
    ]);
    expect(fn () => McpOAuth::client())->toThrow(McpOAuthException::class, 'registration_limit_exceeded');
    $this->assertDatabaseCount('mcp_oauth_clients', 1);
});

it('rejects duplicate or array-form parameters and JSON at the OAuth token endpoint', function () {
    $this->postJson('/mcp/oauth/token', ['grant_type' => 'authorization_code'])->assertStatus(415);
    $this->call('POST', '/mcp/oauth/token', [], [], [], [
        'CONTENT_TYPE' => 'application/x-www-form-urlencoded', 'HTTP_ACCEPT' => 'application/json',
    ], 'client_id=one&client_id=two')->assertBadRequest()->assertJsonPath('error', 'invalid_request');
    $this->call('POST', '/mcp/oauth/token', [], [], [], [
        'CONTENT_TYPE' => 'application/x-www-form-urlencoded', 'HTTP_ACCEPT' => 'application/json',
    ], 'client_id%5B%5D=one')->assertBadRequest();
    $this->getJson('/mcp/oauth/authorize?client_id=one&client_id=two')->assertBadRequest();
});

it('never reflects credential material from expected invalid requests or form validation', function () {
    [, $browser] = McpOAuth::login();
    $response = McpOAuth::formPost('/mcp/oauth/token', [
        'client_id' => 'invalid-client', 'client_secret' => 'synthetic-secret-canary',
        'grant_type' => 'authorization_code', 'code' => 'synthetic-code-canary',
        'code_verifier' => 'synthetic-verifier-canary', 'resource' => config('mcp.formy.resource_url'),
    ])->assertUnauthorized();
    expect($response->getContent())->not->toContain('canary')
        ->and($response->json())->toHaveKeys(['error', 'error_description']);
    $request = McpOAuth::begin(McpOAuth::client());
    $invalid = McpOAuth::browser($browser, 'POST', '/mcp/consent-requests/'.$request['request_id'].'/decision', [
        'decision' => 'approve', 'decision_token' => 'synthetic-decision-canary',
    ])->assertUnprocessable();
    expect($invalid->getContent())->not->toContain('canary');
});

it('refuses non-bearer prefixes and duplicate credentials without falling back to another guard', function () {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    foreach (['prefix Bearer ', 'Bearer Bearer ', 'Basic '] as $prefix) {
        McpOAuth::resetAuth();
        $this->postJson('/__tests/mcp-oauth-resource', [], ['Authorization' => $prefix.$tokens['access_token']])->assertUnauthorized();
        McpOAuth::browser($browser, 'GET', '/mcp/connections', headers: ['Authorization' => $prefix.$browser])->assertUnauthorized();
    }
    McpOAuth::resetAuth();
    $this->postJson('/__tests/mcp-oauth-resource', [], [
        'Authorization' => 'Bearer '.$tokens['access_token'].', Bearer '.$tokens['access_token'],
    ])->assertUnauthorized();
});

it('renders only fixed safe OAuth error codes and advertises usable configured endpoints', function () {
    $response = (new McpOAuthException('synthetic-secret-error-canary'))->render();
    expect($response->getData(true)['error'])->toBe('server_error')
        ->and($response->getContent())->not->toContain('canary');
    config(['mcp.authorization_server' => 'https://formy-mcp.example.test/unrouted-prefix']);
    $this->getJson('/.well-known/oauth-authorization-server')->assertStatus(503)->assertJsonPath('error', 'server_error');
});
