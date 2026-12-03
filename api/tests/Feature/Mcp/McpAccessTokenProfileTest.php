<?php

use App\Models\Mcp\McpRefreshFamily;
use Laravel\Passport\ApiTokenCookieFactory;
use Laravel\Passport\Passport;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpReadRuntime;
use Tests\Helpers\McpTokenClaims;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(fn () => McpReadRuntime::configure());

it('rejects correctly signed tokens outside the one resource audience and client claim profile', function (string $field, mixed $value) {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    [$header, $claims] = McpTokenClaims::decode($tokens['access_token']);
    $claims[$field] = match ($value) {
        'CLIENT-ID' => $client['client_id'],
        'RESOURCE-ARRAY' => [config('mcp.formy.resource_url')],
        'RESOURCE-PAIR' => [config('mcp.formy.resource_url'), $client['client_id']],
        'RESOURCE-OBJECT' => (object) ['0' => config('mcp.formy.resource_url')],
        'NOW-FLOAT' => (float) $claims['iat'] + 0.25,
        'NOW-STRING' => (string) $claims['iat'],
        'FUTURE' => time() + 3600,
        'EXPIRED' => time() - 3600,
        default => $value,
    };
    McpReadRuntime::request(McpTokenClaims::sign($header, $claims))->assertUnauthorized()
        ->assertHeaderContains('WWW-Authenticate', 'Bearer');
    McpReadRuntime::request($tokens['access_token'])->assertOk();
})->with([
    ['aud', 'CLIENT-ID'],
    ['aud', 'RESOURCE-ARRAY'],
    ['aud', 'RESOURCE-PAIR'],
    ['aud', 'RESOURCE-OBJECT'],
    ['aud', 'https://other-resource.example.test/mcp'],
    ['aud', null],
    ['iss', 'https://other-issuer.example.test'],
    ['client_id', 'https://unregistered.example.com/client.json'],
    ['client_id', null],
    ['sub', '1'],
    ['jti', str_repeat('f', 80)],
    ['scope', 'mcp:use account.read account.read'],
    ['scope', "mcp:use\taccount.read"],
    ['scope', 'mcp:use *'],
    ['scope', 'mcp:use'],
    ['scope', []],
    ['scopes', ['mcp:use', 'account.read']],
    ['resource', 'https://formy-mcp.example.test/mcp'],
    ['iat', 'NOW-FLOAT'],
    ['iat', 'NOW-STRING'],
    ['iat', 'FUTURE'],
    ['nbf', []],
    ['nbf', 'FUTURE'],
    ['exp', 'EXPIRED'],
]);

it('requires every canonical wire claim rather than treating absent claims as library defaults', function (string $field) {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    [$header, $claims] = McpTokenClaims::decode($tokens['access_token']);
    unset($claims[$field]);
    McpReadRuntime::request(McpTokenClaims::sign($header, $claims))->assertUnauthorized();
})->with(['aud', 'iss', 'client_id', 'sub', 'jti', 'iat', 'nbf', 'exp', 'scope']);

it('rejects legacy token headers and caller supplied algorithms or keys', function (string $field, mixed $value) {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    [$header, $claims] = McpTokenClaims::decode($tokens['access_token']);
    if ($value === null) {
        unset($header[$field]);
    } else {
        $header[$field] = $value;
    }
    McpReadRuntime::request(McpTokenClaims::sign($header, $claims))->assertUnauthorized();
})->with([
    ['typ', 'JWT'],
    ['typ', null],
    ['alg', 'none'],
    ['alg', 'HS256'],
    ['jku', 'https://attacker.example.com/keys.json'],
    ['jwk', (object) ['kty' => 'RSA']],
]);

it('revokes a new-profile expired issuance proof without making it usable as a bearer', function () {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    $this->travel(301)->seconds();
    McpReadRuntime::request($tokens['access_token'])->assertUnauthorized();
    McpOAuth::formPost('/mcp/oauth/revoke', [
        'client_id' => $client['client_id'], 'token' => $tokens['access_token'],
    ])->assertOk();
    expect(McpRefreshFamily::query()->firstOrFail()->revoked_at)->not->toBeNull();
    McpReadRuntime::request($tokens['access_token'])->assertUnauthorized();
});

it('does not revoke a family from a signed legacy client-audience token', function () {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    [$header, $claims] = McpTokenClaims::decode($tokens['access_token']);
    $header['typ'] = 'JWT';
    $claims['aud'] = $client['client_id'];
    $claims['scopes'] = explode(' ', $claims['scope']);
    unset($claims['iss'], $claims['client_id'], $claims['scope']);
    McpOAuth::formPost('/mcp/oauth/revoke', [
        'client_id' => $client['client_id'], 'token' => McpTokenClaims::sign($header, $claims),
    ])->assertOk();
    expect(McpRefreshFamily::query()->firstOrFail()->revoked_at)->toBeNull();
    McpReadRuntime::request($tokens['access_token'])->assertOk();
});

it('rejects browser JWT real PAT and genuine Passport cookie-only credentials on the reserved resource', function () {
    [$user, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    $principalId = McpOAuth::context($tokens['access_token'])->identifiers()['principal_id'];
    $cookie = app(ApiTokenCookieFactory::class)->make($principalId, 'synthetic-csrf');
    $this->withUnencryptedCookie(Passport::cookie(), $cookie->getValue());
    config(['formy.actor_provider' => 'local']);
    foreach ([$browser, $user->createToken('Real PAT boundary proof')->plainTextToken, ''] as $credential) {
        McpReadRuntime::request($credential)->assertUnauthorized()->assertHeaderContains('WWW-Authenticate', 'resource_metadata=');
    }
    McpReadRuntime::request($tokens['access_token'])->assertOk();
    McpOAuth::browser($browser, 'GET', '/mcp/connections')->assertOk();
    config(['formy.actor_provider' => 'auth']);
    McpOAuth::resetAuth();
    $this->getJson('/user', ['Authorization' => 'Bearer '.$browser])->assertOk();
    McpOAuth::resetAuth();
    $this->getJson('/user', ['Authorization' => 'Bearer '.$tokens['access_token']])->assertUnauthorized();
});
