<?php

use App\Http\Middleware\Mcp\AuthenticateMcpBrowser;
use App\Models\Mcp\McpAuthorizationRequest;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpConsent;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Models\UserWorkspace;
use App\Service\Mcp\Auth\McpGrantSet;
use App\Service\Mcp\Contracts\Grant;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Tests\Helpers\McpOAuth;
use Tymon\JWTAuth\Facades\JWTAuth;

beforeEach(fn () => McpOAuth::configure());

it('binds each consent decision to one real browser JWT account and one immutable request', function () {
    [$user, $browser] = McpOAuth::login();
    [, $otherBrowser] = McpOAuth::login();
    $request = McpOAuth::begin(McpOAuth::client());
    $path = '/mcp/consent-requests/'.$request['request_id'];
    McpOAuth::browser($browser, 'POST', $path.'/bind', ['handoff' => str_repeat('x', 64)])->assertNotFound();
    $bound = McpOAuth::browser($browser, 'POST', $path.'/bind', ['handoff' => $request['handoff']])->assertOk()->json();
    expect($bound['default_authority'])->toBe(['account_grants' => [], 'workspaces' => []])
        ->and($bound['actor']['id'])->toBe($user->id)
        ->and($bound['consent_is_operation_approval'])->toBeFalse()
        ->and($bound['issuer'])->toBe(config('mcp.authorization_server'))
        ->and($bound['redirect_uri'])->toBe($request['params']['redirect_uri'])
        ->and($bound['requested_grants'])->toBe([['value' => 'account.read', 'category' => 'domain', 'default_granted' => false]]);
    McpOAuth::browser($browser, 'POST', $path.'/bind', ['handoff' => $request['handoff']])->assertConflict();
    $decision = [
        'decision' => 'approve', 'decision_token' => $bound['decision_token'],
        'authority' => ['account_grants' => ['account.read'], 'workspaces' => []],
    ];
    McpOAuth::browser($otherBrowser, 'POST', $path.'/decision', $decision)->assertConflict();
    [, $newSession] = McpOAuth::login($user);
    McpOAuth::browser($newSession, 'POST', $path.'/decision', $decision)->assertConflict();
    $result = McpOAuth::browser($browser, 'POST', $path.'/decision', $decision)->assertOk()->json();
    expect($result)->toHaveKeys(['redirect_url', 'connection_id']);
    McpOAuth::browser($browser, 'POST', $path.'/decision', $decision)->assertConflict();
    $this->assertDatabaseCount('mcp_consents', 1);
    $this->assertDatabaseCount('mcp_oauth_principals', 1);
    $stored = DB::table('mcp_authorization_requests')->first();
    expect($stored->parameters)->not->toContain($request['params']['state'])
        ->and($stored->handoff_hash)->not->toBe($request['handoff'])
        ->and($stored->decision_hash)->not->toBe($bound['decision_token']);
});

it('rejects cross-origin absent-origin cookie-only local-actor and impersonated browser authority', function () {
    [$user, $browser] = McpOAuth::login();
    config(['formy.actor_provider' => 'local']);
    foreach (['https://attacker.example.test', '', 'null', 'https://formy.example.test.evil'] as $origin) {
        McpOAuth::browser($browser, 'GET', '/mcp/connections', headers: ['Origin' => $origin])->assertForbidden();
    }
    McpOAuth::browser('', 'GET', '/mcp/connections')->assertUnauthorized();
    $impersonated = JWTAuth::claims(['admin_impersonating' => true, 'impersonator_id' => $user->id])->fromUser($user);
    McpOAuth::browser($impersonated, 'GET', '/mcp/connections')->assertForbidden();
    $this->withCookie(config('passport.cookie', 'laravel_token'), $browser);
    McpOAuth::browser('', 'GET', '/mcp/connections')->assertUnauthorized();
});

it('clears browser guard state after both successful and denied authentication', function (string $case) {
    [$user, $browser] = McpOAuth::login();
    $status = 200;
    if ($case === 'blocked') {
        $user->update(['blocked_at' => now()]);
        $status = 403;
    } elseif ($case === 'impersonated') {
        $browser = JWTAuth::claims(['admin_impersonating' => true])->fromUser($user);
        $status = 403;
    } elseif ($case === 'invalid') {
        $browser = 'e30.e30.invalid';
        $status = 401;
    }

    McpOAuth::browser($browser, 'GET', '/mcp/connections')->assertStatus($status);
    expect(auth('api')->hasUser())->toBeFalse()
        ->and(auth('api')->setRequest(Request::create('/mcp/connections'))->user())->toBeNull()
        ->and(auth('api')->getToken() === null)->toBeTrue()
        ->and(app('request')->attributes->has(AuthenticateMcpBrowser::TOKEN_HASH))->toBeFalse();
})->with(['allowed', 'blocked', 'impersonated', 'invalid']);

it('normalizes real denied consent to the exact chosen callback without vendor parameters', function (
    string $registered,
    string $chosen,
    string $applicationType,
) {
    config(['mcp.formy.oauth.registration_profiles' => [
        'callback-denial' => [
            'redirect_uris' => [$registered],
            'application_type' => $applicationType,
            'token_endpoint_auth_method' => 'none',
            'dynamic' => false,
            'max_clients' => 20,
        ],
    ]]);
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client(['redirect_uris' => [$registered], 'application_type' => $applicationType]);
    $request = McpOAuth::begin($client, [
        'redirect_uri' => $chosen,
        'state' => 'synthetic-state+/:%=&?0',
    ]);
    $path = '/mcp/consent-requests/'.$request['request_id'];
    $bound = McpOAuth::browser($browser, 'POST', $path.'/bind', ['handoff' => $request['handoff']])->assertOk()->json();
    $decision = [
        'decision' => 'deny', 'decision_token' => $bound['decision_token'],
    ];
    $response = McpOAuth::browser($browser, 'POST', $path.'/decision', $decision)->assertOk();
    $result = $response->json();
    $expected = [
        'error' => 'access_denied',
        'error_description' => 'The authorization request was denied.',
        'state' => $request['params']['state'],
        'iss' => config('mcp.authorization_server'),
    ];
    $prefix = $chosen.(str_contains($chosen, '?') ? '&' : '?');
    expect($result['connection_id'])->toBeNull()
        ->and($result['redirect_url'])->toBe($prefix.http_build_query($expected, '', '&', PHP_QUERY_RFC3986))
        ->and($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and(McpAuthorizationRequest::query()->findOrFail($request['request_id'])->consumed_at)->not->toBeNull();
    parse_str(substr($result['redirect_url'], strlen($prefix)), $query);
    expect($query)->toBe($expected);
    $this->assertDatabaseCount('mcp_oauth_principals', 0);
    $this->assertDatabaseCount('mcp_connections', 0);
    $this->assertDatabaseCount('mcp_consents', 0);
    $this->assertDatabaseCount('mcp_oauth_auth_codes', 0);
    $this->assertDatabaseCount('mcp_oauth_access_tokens', 0);
    $this->assertDatabaseCount('mcp_oauth_refresh_tokens', 0);
    McpOAuth::browser($browser, 'POST', $path.'/decision', $decision)->assertConflict()->assertJsonPath('error', 'consent_conflict');
})->with([
    'web' => ['https://client.example.test/callback', 'https://client.example.test/callback', 'web'],
    'exact query prefix' => [
        'https://client.example.test/callback?flow=a%2fb&tag=one&tag=two',
        'https://client.example.test/callback?flow=a%2fb&tag=one&tag=two',
        'web',
    ],
    'native IPv4 chosen port' => [
        'http://127.0.0.1/callback?flow=a%2fb',
        'http://127.0.0.1:49391/callback?flow=a%2fb',
        'native',
    ],
    'native IPv6 chosen port' => [
        'http://[::1]/callback?flow=a%2fb',
        'http://[::1]:49391/callback?flow=a%2fb',
        'native',
    ],
    'native private scheme' => [
        'test.formy.client:/oauth/callback?flow=a%2fb',
        'test.formy.client:/oauth/callback?flow=a%2fb',
        'native',
    ],
]);

it('expires pending requests and prevents selected scopes from exceeding the original request', function () {
    [, $browser] = McpOAuth::login();
    $request = McpOAuth::begin(McpOAuth::client());
    $path = '/mcp/consent-requests/'.$request['request_id'];
    $bound = McpOAuth::browser($browser, 'POST', $path.'/bind', ['handoff' => $request['handoff']])->assertOk()->json();
    McpOAuth::browser($browser, 'POST', $path.'/decision', [
        'decision' => 'approve', 'decision_token' => $bound['decision_token'],
        'authority' => ['account_grants' => ['account.read', 'account.delete'], 'workspaces' => []],
    ])->assertBadRequest()->assertJsonPath('error', 'invalid_scope');
    expect(McpAuthorizationRequest::query()->firstOrFail()->consumed_at)->toBeNull();
    McpAuthorizationRequest::query()->update(['expires_at' => now()->subSecond()]);
    McpOAuth::browser($browser, 'POST', $path.'/decision', [
        'decision' => 'deny', 'decision_token' => $bound['decision_token'],
    ])->assertConflict();
    $this->assertDatabaseCount('mcp_consents', 0);
});

it('supersedes consent without ever widening already issued credentials', function () {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $old = McpOAuth::tokens($client, $browser);
    $code = McpOAuth::code($client, $browser, [
        'account_grants' => ['account.read', 'workspaces.create'], 'workspaces' => [],
    ], ['scope' => 'mcp:use account.read workspaces.create'], [
        'connection_id' => $old['connection_id'], 'consent_version' => 1,
    ]);
    $new = McpOAuth::exchange($client, $code)->assertOk()->json();
    McpOAuth::resource($old['access_token'])->assertUnauthorized();
    McpOAuth::refresh($client, $old['refresh_token'])->assertBadRequest();
    McpOAuth::resource($new['access_token'])->assertOk()->assertJsonPath('identity.consent_version', 2);
    expect(McpConsent::query()->where('version', 1)->firstOrFail()->authority['selection']['account_grants'])
        ->toBe(['account.read'])
        ->and(McpConnection::query()->count())->toBe(1)
        ->and(McpOAuthPrincipal::query()->whereNull('revoked_at')->count())->toBe(1);
});

it('lets only the owner reduce grants or disconnect and never expands scope through reduction', function () {
    [, $browser] = McpOAuth::login();
    [, $other] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    $path = '/mcp/connections/'.$tokens['connection_id'];
    McpOAuth::browser($other, 'GET', $path)->assertNotFound();
    McpOAuth::browser($other, 'DELETE', $path)->assertNotFound();
    McpOAuth::browser($browser, 'PUT', $path.'/grants', [
        'consent_version' => 1, 'authority' => ['account_grants' => ['account.read', 'account.delete'], 'workspaces' => []],
    ])->assertBadRequest();
    McpOAuth::browser($browser, 'PUT', $path.'/grants', [
        'consent_version' => 1, 'authority' => ['account_grants' => [], 'workspaces' => []],
    ])->assertOk()->assertJsonPath('consent_version', 2)->assertJsonPath('reauthorization_required', true);
    McpOAuth::resource($tokens['access_token'])->assertUnauthorized();
    McpOAuth::browser($browser, 'PUT', $path.'/grants', [
        'consent_version' => 1, 'authority' => ['account_grants' => [], 'workspaces' => []],
    ])->assertConflict();
    McpOAuth::browser($browser, 'DELETE', $path)->assertNoContent();
    McpOAuth::browser($browser, 'DELETE', $path)->assertNoContent();
    expect(McpConnection::query()->firstOrFail()->revoked_at)->not->toBeNull();
});

it('invalidates credentials on membership removal rejoin or role changes in either direction', function (string $change) {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $membership = UserWorkspace::query()->where('workspace_id', $workspace->id)->where('user_id', $user->id)->firstOrFail();
    if ($change === 'promotion') {
        $membership->update(['role' => 'readonly']);
    }
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser, [
        'account_grants' => [],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['workspaces.read'], 'forms' => null]],
    ], ['scope' => 'mcp:use workspaces.read']);
    match ($change) {
        'removal', 'rejoin' => $membership->delete(),
        'demotion' => $membership->update(['role' => 'readonly']),
        'promotion' => $membership->update(['role' => 'admin']),
    };
    if ($change === 'rejoin') {
        $workspace->users()->attach($user->id, ['role' => 'admin']);
    }
    McpOAuth::resource($tokens['access_token'])->assertUnauthorized();
    McpOAuth::refresh($client, $tokens['refresh_token'])->assertBadRequest();
})->with(['removal', 'rejoin', 'demotion', 'promotion']);

it('never derives tenant authority from administrator status or account workspace creation', function () {
    [$user] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $grants = McpGrantSet::select($user, [
        'account_grants' => ['workspaces.create'], 'workspaces' => [],
    ], ['mcp:use', 'workspaces.create']);
    expect($grants->allowsAccount(Grant::WorkspacesCreate))->toBeTrue()
        ->and($grants->allowsWorkspace(Grant::WorkspacesCreate, $workspace->id))->toBeFalse()
        ->and($grants->allowsWorkspace(Grant::FormsDraftsWrite, $workspace->id))->toBeFalse()
        ->and($grants->allowsAccount(Grant::AccountDelete))->toBeFalse();
});

it('revokes delegated credentials when MFA is enrolled or its enrollment is replaced', function () {
    [$user, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    $user->createTwoFactorAuth();
    $user->enableTwoFactorAuth();
    McpOAuth::resource($tokens['access_token'])->assertUnauthorized();
    McpOAuth::refresh($client, $tokens['refresh_token'])->assertBadRequest();
    $this->assertDatabaseCount('mcp_consents', 1);
});
