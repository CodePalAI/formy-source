<?php

use App\Models\Mcp\Clients\McpClientIdentity;
use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpAuthorizationRequest;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpRefreshFamily;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpPrincipalValidator;
use App\Service\Mcp\Clients\McpCimdResolver;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\OutboxWorker;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Support\Facades\DB;
use Tests\Helpers\McpMetadataOrigin;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpOperationTestExecutor;
use Tests\Helpers\McpReadRuntime;
use Tests\Helpers\McpTokenClaims;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpReadRuntime::configure();
    $this->origin = new McpMetadataOrigin();
    $this->origin->install();
    $this->client = ['client_id' => $this->origin->url()->value, 'redirect_uris' => ['https://client.example.com/callback']];
});

afterEach(function () {
    $this->origin->close();
});

it('uses a real fetched URL identifier through PKCE consent code refresh bearer and revocation', function () {
    $this->getJson('/.well-known/oauth-authorization-server')->assertOk()
        ->assertJsonPath('client_id_metadata_document_supported', true);
    [$user, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens($this->client, $browser);
    $context = McpOAuth::context($tokens['access_token']);
    [$header, $claims] = McpTokenClaims::decode($tokens['access_token']);
    $internalId = $context->identifiers()['client_id'];
    expect($internalId)->not->toBe($this->client['client_id'])
        ->and($claims['aud'])->toBe(config('mcp.formy.resource_url'))
        ->and($claims['client_id'])->toBe($this->client['client_id'])
        ->and($claims['iss'])->toBe(config('mcp.authorization_server'))
        ->and($header['typ'])->toBe('at+jwt')
        ->and(McpAccessToken::query()->firstOrFail()->client_id)->toBe($internalId)
        ->and($this->origin->requests())->toHaveCount(1);
    $pending = McpAuthorizationRequest::query()->firstOrFail();
    expect($pending->client_id)->toBe($internalId)
        ->and($pending->parameters['client_binding']['protocol_id'])->toBe($this->client['client_id'])
        ->and($pending->parameters['client_binding']['client_id'])->toBe($internalId)
        ->and($pending->parameters['policy_version'])->toBe(3);
    McpReadRuntime::request($tokens['access_token'])->assertOk();
    McpOAuth::browser($browser, 'GET', '/mcp/connections/'.$tokens['connection_id'])->assertOk()
        ->assertJsonPath('client.protocol_client_id', $this->client['client_id'])
        ->assertJsonPath('client.registration_source', 'cimd')
        ->assertJsonPath('client.metadata_trusted', false);
    $rotated = McpOAuth::refresh($this->client, $tokens['refresh_token'])->assertOk()->json();
    McpReadRuntime::request($tokens['access_token'])->assertUnauthorized();
    McpReadRuntime::request($rotated['access_token'])->assertOk();
    McpOAuth::formPost('/mcp/oauth/revoke', [
        'client_id' => $this->client['client_id'], 'token' => $rotated['refresh_token'],
    ])->assertOk();
    expect(McpRefreshFamily::query()->firstOrFail()->revoked_at)->not->toBeNull()
        ->and($this->origin->requests())->toHaveCount(1);
    McpReadRuntime::request($rotated['access_token'])->assertUnauthorized();
});

it('connects a hosted connector whose document adds jwt-bearer and whose requests omit scope and resource', function () {
    $this->origin->state(['body' => json_encode($this->origin->metadata([
        'grant_types' => ['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:jwt-bearer'],
    ]), JSON_THROW_ON_ERROR)]);
    [, $browser] = McpOAuth::login();
    $code = McpOAuth::code($this->client, $browser, [], ['scope' => null, 'resource' => null]);
    $pending = McpAuthorizationRequest::query()->findOrFail($code['request_id']);
    $client = McpOAuthClient::query()->findOrFail($pending->client_id);
    expect($pending->parameters['request']['resource'])->toBe(config('mcp.formy.resource_url'))
        ->and(explode(' ', $pending->parameters['request']['scope']))->toBe($client->scopes)
        ->and($client->grant_types)->toBe(['authorization_code', 'refresh_token']);

    $tokens = McpOAuth::formPost('/mcp/oauth/token', [
        'grant_type' => 'authorization_code', 'client_id' => $this->client['client_id'],
        'redirect_uri' => $code['params']['redirect_uri'], 'code' => $code['code'], 'code_verifier' => $code['verifier'],
    ])->assertOk()->json();
    expect($tokens['resource'])->toBe(config('mcp.formy.resource_url'))
        ->and(explode(' ', $tokens['scope']))->toEqualCanonicalizing(['mcp:use', 'account.read']);
    McpReadRuntime::request($tokens['access_token'])->assertOk();

    $rotated = McpOAuth::formPost('/mcp/oauth/token', [
        'grant_type' => 'refresh_token', 'client_id' => $this->client['client_id'], 'refresh_token' => $tokens['refresh_token'],
    ])->assertOk()->json();
    McpReadRuntime::request($rotated['access_token'])->assertOk();
    McpOAuth::refresh($this->client, $rotated['refresh_token'], ['resource' => 'https://attacker.example.test/mcp'])
        ->assertBadRequest()->assertJsonPath('error', 'invalid_target');
});

it('never accepts the internal CIMD UUID as protocol identity or signed client claim', function () {
    [, $browser] = McpOAuth::login();
    $code = McpOAuth::code($this->client, $browser);
    $internalId = McpAuthorizationRequest::query()->findOrFail($code['request_id'])->client_id;
    McpOAuth::exchange($this->client, $code, ['client_id' => $internalId])->assertUnauthorized();
    $tokens = McpOAuth::exchange($this->client, $code)->assertOk()->json();
    [$header, $claims] = McpTokenClaims::decode($tokens['access_token']);
    $claims['client_id'] = $internalId;
    McpReadRuntime::request(McpTokenClaims::sign($header, $claims))->assertUnauthorized();
    McpOAuth::refresh($this->client, $tokens['refresh_token'], ['client_id' => $internalId])->assertUnauthorized();
    McpReadRuntime::request($tokens['access_token'])->assertOk();
    expect($this->origin->requests())->toHaveCount(1);
});

it('does not add metadata cache expiry to a previously issued bearer or saved reference', function () {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens($this->client, $browser);
    $reference = McpCredentialReference::fromContext(McpOAuth::context($tokens['access_token']));
    McpClientIdentity::query()->update(['fresh_until' => now()->subSecond()]);
    $this->origin->state(['status' => 500]);
    McpReadRuntime::request($tokens['access_token'])->assertOk();
    expect(app(McpCredentialValidator::class)->fromReference($reference)->tokenId)->toBe($reference->tokenId)
        ->and($this->origin->requests())->toHaveCount(1);
    McpOAuth::refresh($this->client, $tokens['refresh_token'])->assertBadRequest()->assertJsonPath('error', 'invalid_client_metadata');
    McpReadRuntime::request($tokens['access_token'])->assertOk();
    expect(app(McpCredentialValidator::class)->fromReference($reference)->tokenId)->toBe($reference->tokenId)
        ->and($this->origin->requests())->toHaveCount(2);
});

it('uses each successful no-store fetch for that acquisition only and never fetches during browser decisions', function () {
    $this->origin->state(['headers' => ['Cache-Control' => 'no-store']]);
    [, $browser] = McpOAuth::login();
    $code = McpOAuth::code($this->client, $browser);
    expect($this->origin->requests())->toHaveCount(1);
    $tokens = McpOAuth::exchange($this->client, $code)->assertOk()->json();
    expect($this->origin->requests())->toHaveCount(2);
    $rotated = McpOAuth::refresh($this->client, $tokens['refresh_token'])->assertOk()->json();
    expect($this->origin->requests())->toHaveCount(3);
    McpReadRuntime::request($rotated['access_token'])->assertOk();
    expect($this->origin->requests())->toHaveCount(3);
});

it('fences stale pending consent and codes when real metadata creates a new internal version', function (bool $approved) {
    [, $browser] = McpOAuth::login();
    $pending = $approved ? McpOAuth::code($this->client, $browser) : McpOAuth::begin($this->client);
    $old = McpAuthorizationRequest::query()->findOrFail($pending['request_id']);
    $bytes = $old->getRawOriginal('parameters');
    McpClientIdentity::query()->update(['fresh_until' => now()->subSecond()]);
    $this->origin->state(['body' => json_encode($this->origin->metadata(['client_name' => 'Changed remote declaration']), JSON_THROW_ON_ERROR)]);
    if ($approved) {
        McpOAuth::exchange($this->client, $pending)->assertBadRequest()->assertJsonPath('error', 'invalid_grant');
    } else {
        app(McpCimdResolver::class)->resolve($this->client['client_id']);
        McpOAuth::browser($browser, 'POST', '/mcp/consent-requests/'.$pending['request_id'].'/bind', [
            'handoff' => $pending['handoff'],
        ])->assertForbidden();
    }
    expect($old->fresh()->getRawOriginal('parameters'))->toBe($bytes)
        ->and(McpOAuthClient::query()->findOrFail($old->client_id)->revoked)->toBeTrue()
        ->and($this->origin->requests())->toHaveCount(2);
})->with([false, true]);

it('can revoke a genuinely issued token after its metadata version is retired without reauthorizing it', function () {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens($this->client, $browser);
    $old = McpOAuth::context($tokens['access_token']);
    McpClientIdentity::query()->update(['fresh_until' => now()->subSecond()]);
    $this->origin->state(['body' => json_encode($this->origin->metadata(['client_name' => 'New client declaration']), JSON_THROW_ON_ERROR)]);
    app(McpCimdResolver::class)->resolve($this->client['client_id']);
    McpReadRuntime::request($tokens['access_token'])->assertUnauthorized();
    McpOAuth::browser($browser, 'GET', '/mcp/connections/'.$tokens['connection_id'])->assertOk()
        ->assertJsonPath('client.revoked', true)->assertJsonPath('reauthorization_required', true);
    McpOAuth::formPost('/mcp/oauth/revoke', [
        'client_id' => $this->client['client_id'], 'token' => $tokens['access_token'],
    ])->assertOk();
    expect(McpRefreshFamily::query()->findOrFail($old->familyId)->revoked_at)->not->toBeNull()
        ->and($this->origin->requests())->toHaveCount(2);
    McpReadRuntime::request($tokens['access_token'])->assertUnauthorized();
});

it('rejects even cached resolution inside a database transaction or genuine native authority scope', function () {
    [$user] = McpOAuth::login();
    app(McpCimdResolver::class)->resolve($this->client['client_id']);
    expect(fn () => DB::transaction(fn () => app(McpCimdResolver::class)->resolve($this->client['client_id'])))
        ->toThrow(LogicException::class);
    app(NativeEntitlementRoots::class)->run(new EntitlementReadSet(EntitlementProfile::AccountWorkspaces, []), [$user->id], function (): void {
        expect(fn () => app(McpCimdResolver::class)->resolve($this->client['client_id']))->toThrow(LogicException::class);
    });
    expect($this->origin->requests())->toHaveCount(1);
    app(McpClientIdentifiers::class)->assertCurrent(McpOAuthClient::query()->firstOrFail());
});

it('treats published CIMD scope text as metadata rather than adding or replacing the operator ceiling', function () {
    $this->origin->state(['body' => json_encode($this->origin->metadata(['scope' => 'not-a-delegated-grant']), JSON_THROW_ON_ERROR)]);
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens($this->client, $browser);
    expect($tokens['scope'])->toBe('account.read mcp:use');
    McpReadRuntime::request($tokens['access_token'])->assertOk();
});

it('keeps genuine sealed URL-client work independent of cache TTL but stops it on actual metadata retirement', function (bool $retire) {
    McpOperations::configure(durable: true);
    McpOperations::schema();
    app()->instance(McpOperationTestExecutor::class, new McpOperationTestExecutor());
    app(EffectExecutors::class)->register('test.delivery', app(McpOperationTestExecutor::class));
    $fixture = McpOperations::fixture();
    $tokens = McpOAuth::tokens($this->client, $fixture['browser'], $fixture['context']->grants()->selection(), [
        'scope' => implode(' ', $fixture['context']->tokenScopes),
    ]);
    $fixture = [...$fixture, 'client' => $this->client, 'tokens' => $tokens, 'context' => McpOAuth::context($tokens['access_token'])];
    $operation = McpOperations::approvedDurable($fixture);
    $deadline = $operation->executionGrant->expires_at;
    $this->travel(301)->seconds();
    $this->origin->state(['status' => 500]);
    expect(fn () => app(McpCimdResolver::class)->resolve($this->client['client_id']))->toThrow(McpOAuthException::class);
    $effects = $operation->effects()->orderBy('position')->get();
    app(OutboxWorker::class)->run($effects[0]->id);
    $this->assertDatabaseCount('mcp_test_provider_effects', 1);
    expect($this->origin->requests())->toHaveCount(2);
    if ($retire) {
        $this->travel(3)->seconds();
        $this->origin->state(['body' => json_encode($this->origin->metadata(['client_name' => 'Retired sealed-work issuer metadata']), JSON_THROW_ON_ERROR)]);
        app(McpCimdResolver::class)->resolve($this->client['client_id']);
        $ids = $fixture['context']->identifiers();
        expect(fn () => app(McpPrincipalValidator::class)->validate($ids['principal_id'], $ids['client_id']))
            ->toThrow(McpOAuthException::class, 'invalid_grant');
    }
    app(OutboxWorker::class)->run($effects[1]->id);
    $this->assertDatabaseCount('mcp_test_provider_effects', $retire ? 1 : 2);
    expect($operation->fresh()->executionGrant->expires_at->equalTo($deadline))->toBeTrue()
        ->and($this->origin->requests())->toHaveCount($retire ? 3 : 2);
})->with([false, true]);
