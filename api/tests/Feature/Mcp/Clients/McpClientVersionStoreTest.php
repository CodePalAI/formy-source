<?php

use App\Models\Mcp\Clients\McpClientIdentity;
use App\Models\Mcp\Clients\McpClientMetadataVersion;
use App\Models\Mcp\McpOAuthClient;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use App\Service\Mcp\Clients\McpClientMetadata;
use App\Service\Mcp\Clients\McpClientMetadataUrl;
use App\Service\Mcp\Clients\McpClientProfile;
use App\Service\Mcp\Clients\McpClientProfiles;
use App\Service\Mcp\Clients\McpClientRegistrationMode;
use App\Service\Mcp\Clients\McpClientVersionStore;
use App\Service\Mcp\Clients\McpProfileClientRegistration;
use App\Service\Mcp\Operations\OperationException;
use Illuminate\Support\Str;
use Tests\Helpers\McpOAuth;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpOAuth::configure();
    app()->instance(McpClientProfiles::class, new McpClientProfiles(McpClientProfile::documentedPublicClients()));
    McpOAuth::publishProfiles();
});

function storedCimdMetadata(string $name = 'Claude Code'): McpClientMetadata
{
    $profile = app(McpClientProfiles::class)->get('claude-code');
    $raw = json_decode(file_get_contents(__DIR__.'/../../../fixtures/McpClients/claude-code-client.json'), false, 8, JSON_THROW_ON_ERROR);
    $raw->client_name = $name;

    return McpClientMetadata::cimd(McpClientMetadataUrl::from($profile->cimdIdentifiers[0]), json_encode($raw), $profile);
}

function storeCimdVersion(string $name = 'Claude Code'): McpOAuthClient
{
    return app(McpClientVersionStore::class)->activate(storedCimdMetadata($name), 300, static fn () => null);
}

it('preserves legacy client identifiers without changing JWT or Sanctum registration', function () {
    $legacy = McpOAuth::client();
    $client = McpOAuthClient::query()->findOrFail($legacy['client_id']);
    $identifiers = app(McpClientIdentifiers::class);
    expect($identifiers->protocolId($client))->toBe($client->id)
        ->and($identifiers->findActiveProtocol($client->id)->id)->toBe($client->id)
        ->and($client->protocol_client_id)->toBeNull();
    $identifiers->assertCurrent($client);
    $this->assertDatabaseCount('mcp_client_metadata_versions', 0);
});

it('maps exact public identifiers to internal UUIDs without accepting a CIMD UUID alias', function () {
    $client = storeCimdVersion();
    $identifiers = app(McpClientIdentifiers::class);
    expect(Str::isUuid($client->id))->toBeTrue()
        ->and($identifiers->protocolId($client))->toBe('https://claude.ai/oauth/claude-code-client-metadata')
        ->and($identifiers->findActiveProtocol($client->protocol_client_id)->id)->toBe($client->id)
        ->and($identifiers->findActiveProtocol($client->id))->toBeNull()
        ->and($identifiers->findActiveProtocol('https://claude.ai:443/oauth/claude-code-client-metadata'))->toBeNull();
    $identifiers->assertCurrent($client);
    $this->assertDatabaseCount('mcp_client_identities', 1);
    $this->assertDatabaseCount('mcp_client_metadata_versions', 1);
});

it('refreshes an unchanged successful snapshot without minting another client version', function () {
    $first = storeCimdVersion();
    McpClientIdentity::query()->update(['fresh_until' => now('UTC')->subMinute()]);
    $next = storeCimdVersion();
    expect($next->id)->toBe($first->id)
        ->and(McpClientIdentity::query()->firstOrFail()->fresh_until->gt(now('UTC')))->toBeTrue();
    $this->assertDatabaseCount('mcp_oauth_clients', 1);
    $this->assertDatabaseCount('mcp_client_metadata_versions', 1);
});

it('retires changed client versions permanently and requires a new UUID even after metadata reversion', function () {
    $first = storeCimdVersion();
    $second = storeCimdVersion('Changed client name');
    $third = storeCimdVersion();
    $identifiers = app(McpClientIdentifiers::class);

    expect(count(array_unique([$first->id, $second->id, $third->id])))->toBe(3)
        ->and($first->fresh()->revoked)->toBeTrue()
        ->and($second->fresh()->revoked)->toBeTrue()
        ->and($third->fresh()->revoked)->toBeFalse()
        ->and($identifiers->protocolId($first))->toBe($third->protocol_client_id)
        ->and($identifiers->findActiveProtocol($third->protocol_client_id)->id)->toBe($third->id)
        ->and(McpClientIdentity::query()->firstOrFail()->version)->toBe(3);
    expect(fn () => $identifiers->assertCurrent($first))->toThrow(McpOAuthException::class, 'invalid_client');
    $this->assertDatabaseCount('mcp_client_metadata_versions', 3);
});

it('does not restore operator-revoked clients through a metadata refresh', function () {
    $first = storeCimdVersion();
    $first->forceFill(['revoked' => true])->save();
    expect(fn () => storeCimdVersion('Changed name'))->toThrow(McpOAuthException::class, 'invalid_client');
    $this->assertDatabaseCount('mcp_oauth_clients', 1);
    $this->assertDatabaseCount('mcp_client_metadata_versions', 1);
});

it('preserves server-narrowed scopes when a security change creates a new version', function () {
    $first = storeCimdVersion();
    $first->forceFill(['scopes' => ['mcp:use', 'context.read']])->save();
    $second = storeCimdVersion('Changed name');
    expect($second->scopes)->toBe(['mcp:use', 'context.read']);
});

it('keeps observed changed authority retired when replacement registration has no capacity', function () {
    $original = app(McpClientProfiles::class)->get('claude-code');
    $profile = new McpClientProfile(
        $original->id,
        $original->applicationType,
        $original->redirectUris,
        cimdIdentifiers: $original->cimdIdentifiers,
        localhostPorts: true,
        maxClients: 1
    );
    app()->instance(McpClientProfiles::class, new McpClientProfiles([$profile]));
    McpOAuth::publishProfiles();
    $first = storeCimdVersion();
    expect(fn () => storeCimdVersion('Changed name'))->toThrow(McpOAuthException::class, 'registration_limit_exceeded');
    expect($first->fresh()->revoked)->toBeTrue()
        ->and(McpClientIdentity::query()->firstOrFail()->state)->toBe('metadata_changed')
        ->and(app(McpClientIdentifiers::class)->findActiveProtocol($first->protocol_client_id))->toBeNull();
    $this->assertDatabaseCount('mcp_oauth_clients', 1);
});

it('does not commit a stale lease or partially publish a replacement', function () {
    $first = storeCimdVersion();
    $checks = 0;
    expect(fn () => app(McpClientVersionStore::class)->activate(
        storedCimdMetadata('Changed name'),
        300,
        function () use (&$checks) {
            if (++$checks === 4) {
                throw new McpOAuthException('server_error', 503);
            }
        },
    ))->toThrow(McpOAuthException::class);
    expect($first->fresh()->revoked)->toBeFalse()
        ->and(McpClientIdentity::query()->firstOrFail()->current_client_id)->toBe($first->id);
    $this->assertDatabaseCount('mcp_client_metadata_versions', 1);
});

it('keeps snapshots immutable and rejects missing or corrupted identity bindings', function () {
    $client = storeCimdVersion();
    $version = McpClientMetadataVersion::query()->findOrFail($client->id);
    expect(fn () => $version->forceFill(['metadata_fingerprint' => str_repeat('0', 64)])->save())
        ->toThrow(OperationException::class);
    McpClientMetadataVersion::query()->whereKey($client->id)->update(['snapshot' => ['broken' => true]]);
    expect(fn () => app(McpClientIdentifiers::class)->assertCurrent($client))->toThrow(McpOAuthException::class);
    $client->forceFill(['protocol_client_id' => null])->save();
    expect(fn () => app(McpClientIdentifiers::class)->protocolId($client))->toThrow(McpOAuthException::class);
});

it('cannot refresh an unchanged cache entry after losing its publication lease', function () {
    $client = storeCimdVersion();
    $expired = now('UTC')->subMinute()->startOfSecond();
    McpClientIdentity::query()->update(['fresh_until' => $expired]);
    $checks = 0;
    expect(fn () => app(McpClientVersionStore::class)->activate(storedCimdMetadata(), 300, function () use (&$checks): void {
        if (++$checks === 3) {
            throw new McpOAuthException('server_error', 503);
        }
    }))->toThrow(McpOAuthException::class, 'server_error');
    expect(McpClientIdentity::query()->firstOrFail()->fresh_until->equalTo($expired))->toBeTrue()
        ->and($client->fresh()->revoked)->toBeFalse();
});

it('binds current registrations to the exact issuer and enabled operator policy', function () {
    $client = storeCimdVersion();
    config(['mcp.authorization_server' => 'https://another-issuer.example.test']);
    expect(app(McpClientIdentifiers::class)->findActiveProtocol($client->protocol_client_id))->toBeNull();
    expect(fn () => app(McpClientIdentifiers::class)->assertCurrent($client))->toThrow(McpOAuthException::class);
    config(['mcp.authorization_server' => 'https://formy-mcp.example.test']);
    app()->instance(McpClientProfiles::class, new McpClientProfiles());
    expect(fn () => app(McpClientIdentifiers::class)->assertCurrent($client))->toThrow(McpOAuthException::class);
});

it('versions managed dynamic native profiles without claiming a verified local process', function () {
    $clientData = app(McpProfileClientRegistration::class)->register((object) [
        'client_name' => 'A self-asserted local application',
        'redirect_uris' => ['http://localhost:8787/callback'],
        'token_endpoint_auth_method' => 'none',
        'grant_types' => ['authorization_code', 'refresh_token'],
        'response_types' => ['code'],
    ], McpClientRegistrationMode::Dynamic);
    $client = McpOAuthClient::query()->findOrFail($clientData['client_id']);
    $identifiers = app(McpClientIdentifiers::class);
    expect($identifiers->protocolId($client))->toBe($client->id)
        ->and($client->protocol_client_id)->toBe($client->id)
        ->and($identifiers->allowsNativeLocalhost($client, 'http://localhost:8787/callback'))->toBeTrue()
        ->and($identifiers->allowsNativeLocalhost($client, 'http://localhost:8788/callback'))->toBeFalse()
        ->and($identifiers->provenance($client))->toMatchArray([
            'registration_source' => 'dynamic', 'metadata_trusted' => false,
            'metadata_origin' => null, 'client_authentication' => 'public_unverified', 'loopback_warning' => true,
        ]);
    app()->instance(McpClientProfiles::class, new McpClientProfiles([
        new McpClientProfile('cursor-desktop', 'native', ['http://localhost/callback'], dynamic: true, localhostPorts: true),
    ]));
    expect(fn () => app(McpClientIdentifiers::class)->assertCurrent($client))->toThrow(McpOAuthException::class);
});

it('returns confidential managed registration secrets once and does not persist them in metadata', function () {
    app()->instance(McpClientProfiles::class, new McpClientProfiles([
        new McpClientProfile('managed-secret', 'web', ['https://client.example.com/callback'], tokenEndpointAuthMethod: 'client_secret_basic'),
    ]));
    McpOAuth::publishProfiles();
    $clientData = app(McpProfileClientRegistration::class)->register((object) [
        'client_name' => 'Managed client',
        'redirect_uris' => ['https://client.example.com/callback'],
        'token_endpoint_auth_method' => 'client_secret_basic',
        'grant_types' => ['authorization_code', 'refresh_token'],
        'response_types' => ['code'],
    ], McpClientRegistrationMode::PreRegistered, 'managed-secret');
    $client = McpOAuthClient::query()->findOrFail($clientData['client_id']);
    expect($clientData['client_secret'])->toBeString()->not->toBeEmpty()
        ->and($client->secret)->not->toBe($clientData['client_secret'])
        ->and(json_encode(McpClientMetadataVersion::query()->findOrFail($client->id)->snapshot))
        ->not->toContain($clientData['client_secret']);
    app(McpClientIdentifiers::class)->assertCurrent($client);
});

it('persistently retires published operator changes and never revives the earlier client on configuration change-back', function () {
    $original = app(McpClientProfiles::class);
    $first = storeCimdVersion();
    $profile = $original->get('claude-code');
    app()->instance(McpClientProfiles::class, new McpClientProfiles([
        new McpClientProfile(
            $profile->id,
            'native',
            $profile->redirectUris,
            cimdIdentifiers: $profile->cimdIdentifiers,
            localhostPorts: true,
            scopeCeiling: ['mcp:use', 'context.read']
        ),
    ]));
    expect(fn () => storeCimdVersion())->toThrow(McpOAuthException::class);
    McpOAuth::publishProfiles();
    expect($first->fresh()->revoked)->toBeTrue();
    $second = storeCimdVersion();
    expect($second->id)->not->toBe($first->id)->and($second->scopes)->toBe(['mcp:use', 'context.read']);
    app()->instance(McpClientProfiles::class, $original);
    expect(fn () => storeCimdVersion())->toThrow(McpOAuthException::class);
    McpOAuth::publishProfiles();
    $third = storeCimdVersion();
    expect($third->id)->not->toBe($first->id)->not->toBe($second->id)
        ->and($first->fresh()->revoked)->toBeTrue()
        ->and($second->fresh()->revoked)->toBeTrue()
        ->and($third->scopes)->toBe(['mcp:use', 'context.read']);
});
