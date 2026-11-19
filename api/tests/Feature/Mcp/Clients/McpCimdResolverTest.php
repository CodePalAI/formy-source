<?php

use App\Models\Mcp\Clients\McpClientIdentity;
use App\Models\Mcp\Clients\McpClientMetadataVersion;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Clients\McpCimdResolver;
use App\Service\Mcp\Clients\McpClientFetchBudget;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use App\Service\Mcp\Clients\McpClientMetadataFetcher;
use App\Service\Mcp\Clients\McpClientMetadataLimits;
use App\Service\Mcp\Clients\McpClientProfile;
use App\Service\Mcp\Clients\McpClientProfiles;
use Illuminate\Cache\ArrayStore;
use Illuminate\Cache\Repository;
use Tests\Helpers\McpMetadataOrigin;
use Tests\Helpers\McpOAuth;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpOAuth::configure();
    $this->origin = new McpMetadataOrigin();
    $this->metadataCache = new Repository(new ArrayStore());
    $limits = new McpClientMetadataLimits();
    app()->instance(McpClientMetadataLimits::class, $limits);
    app()->instance(McpClientProfiles::class, new McpClientProfiles([$this->origin->profile()]));
    McpOAuth::publishProfiles();
    app()->instance(McpClientMetadataFetcher::class, $this->origin->fetcher($limits));
    app()->instance(McpClientFetchBudget::class, new McpClientFetchBudget($this->metadataCache, $limits, app(McpOAuthConfig::class)));
});

afterEach(function () {
    $this->origin->close();
});

it('fetches validates persists and reuses only a fresh successful metadata version', function () {
    $first = app(McpCimdResolver::class)->resolve($this->origin->url()->value);
    $second = app(McpCimdResolver::class)->resolve($this->origin->url()->value);
    expect($second->id)->toBe($first->id)
        ->and($this->origin->requests())->toHaveCount(1)
        ->and(McpClientMetadataVersion::query()->findOrFail($first->id)->registration_mode)->toBe('cimd');
    app(McpClientIdentifiers::class)->assertCurrent($first);
    $this->assertDatabaseCount('mcp_client_metadata_versions', 1);
});

it('does not cache successful no-store responses or punish their immediate revalidation as failures', function () {
    $this->origin->state(['headers' => ['Cache-Control' => 'no-store']]);
    $first = app(McpCimdResolver::class)->resolve($this->origin->url()->value);
    $second = app(McpCimdResolver::class)->resolve($this->origin->url()->value);
    expect($second->id)->toBe($first->id)->and($this->origin->requests())->toHaveCount(2);
    $this->assertDatabaseCount('mcp_client_metadata_versions', 1);
});

it('never fetches logos keys or auxiliary URLs even when the referenced endpoint is reachable', function () {
    $this->origin->state(['body' => json_encode($this->origin->metadata([
        'client_uri' => $this->origin->url()->origin().'/application',
        'logo_uri' => $this->origin->url()->origin().'/logo.png',
        'jwks_uri' => $this->origin->url()->origin().'/keys.json',
        'policy_uri' => $this->origin->url()->origin().'/policy',
        'tos_uri' => $this->origin->url()->origin().'/terms',
    ]), JSON_THROW_ON_ERROR)]);
    app(McpCimdResolver::class)->resolve($this->origin->url()->value);
    expect($this->origin->requests())->toHaveCount(1)
        ->and($this->origin->requests()[0]['request'])->toContain('GET /client.json HTTP/1.1')
        ->not->toContain('/keys.json', '/logo.png', '/application', '/policy', '/terms');
});

it('fails new resolution after expiry without falling back to stale metadata or storing an error body', function () {
    $client = app(McpCimdResolver::class)->resolve($this->origin->url()->value);
    McpClientIdentity::query()->update(['fresh_until' => now('UTC')->subSecond()]);
    $this->origin->state(['status' => 500, 'body' => 'NEVER-CACHE-OR-REFLECT-THIS-BODY']);
    expect(fn () => app(McpCimdResolver::class)->resolve($this->origin->url()->value))->toThrow(McpOAuthException::class);
    expect(fn () => app(McpCimdResolver::class)->resolve($this->origin->url()->value))
        ->toThrow(McpOAuthException::class, 'request_limit_exceeded');

    expect($this->origin->requests())->toHaveCount(2)
        ->and($client->fresh()->revoked)->toBeFalse()
        ->and(McpClientIdentity::query()->firstOrFail()->fresh_until->lt(now('UTC')))->toBeTrue()
        ->and(json_encode(McpClientMetadataVersion::query()->findOrFail($client->id)->snapshot))
        ->not->toContain('NEVER-CACHE-OR-REFLECT-THIS-BODY');
    app(McpClientIdentifiers::class)->assertCurrent($client);
});

it('stores only failure admission state for malformed identity-confused and invalid JSON', function (string $body) {
    $this->origin->state(['body' => $body]);
    $caught = null;
    try {
        app(McpCimdResolver::class)->resolve($this->origin->url()->value);
    } catch (McpOAuthException $exception) {
        $caught = $exception;
    }
    expect($caught)->toBeInstanceOf(McpOAuthException::class);
    $response = $caught->render();
    expect($response->getContent())->not->toContain('private-canary')
        ->and($response->headers->get('Cache-Control'))->toContain('no-store');
    expect(fn () => app(McpCimdResolver::class)->resolve($this->origin->url()->value))
        ->toThrow(McpOAuthException::class, 'request_limit_exceeded');
    $key = McpClientIdentifiers::key(config('mcp.authorization_server'), $this->origin->url()->value);
    $cooldown = 'mcp-client-metadata:'.hash('sha256', config('mcp.authorization_server')).':cooldown:'.$key;
    expect($this->metadataCache->get($cooldown))->toBe(1)->and($this->origin->requests())->toHaveCount(1);
    $this->assertDatabaseCount('mcp_client_identities', 0);
    $this->assertDatabaseCount('mcp_client_metadata_versions', 0);
})->with(['{"private-canary":', '{"client_id":"https://private-canary.example.com/client.json"}', '[]']);

it('retires observed security changes and never restores an earlier UUID when the publisher reverts', function () {
    $first = app(McpCimdResolver::class)->resolve($this->origin->url()->value);
    McpClientIdentity::query()->update(['fresh_until' => now('UTC')->subSecond()]);
    $this->origin->state(['body' => json_encode($this->origin->metadata(['client_name' => 'Changed publisher name']))]);
    $second = app(McpCimdResolver::class)->resolve($this->origin->url()->value);
    McpClientIdentity::query()->update(['fresh_until' => now('UTC')->subSecond()]);
    $this->origin->state([]);
    $third = app(McpCimdResolver::class)->resolve($this->origin->url()->value);

    expect(count(array_unique([$first->id, $second->id, $third->id])))->toBe(3)
        ->and($first->fresh()->revoked)->toBeTrue()
        ->and($second->fresh()->revoked)->toBeTrue()
        ->and($third->fresh()->revoked)->toBeFalse()
        ->and($this->origin->requests())->toHaveCount(3);
});

it('does not reuse a positive cache entry across operator profile changes or exact issuers', function () {
    $first = app(McpCimdResolver::class)->resolve($this->origin->url()->value);
    $profile = $this->origin->profile();
    app()->instance(McpClientProfiles::class, new McpClientProfiles([
        new McpClientProfile(
            $profile->id,
            $profile->applicationType,
            $profile->redirectUris,
            cimdIdentifiers: $profile->cimdIdentifiers,
            maxClients: 21
        ),
    ]));
    McpOAuth::publishProfiles();
    $second = app(McpCimdResolver::class)->resolve($this->origin->url()->value);
    expect($second->id)->not->toBe($first->id)->and($first->fresh()->revoked)->toBeTrue();
    config(['mcp.authorization_server' => 'https://second-issuer.example.test']);
    McpOAuth::publishProfiles();
    $third = app(McpCimdResolver::class)->resolve($this->origin->url()->value);
    expect($third->id)->not->toBe($second->id)->and($this->origin->requests())->toHaveCount(3);
    $this->assertDatabaseCount('mcp_client_identities', 2);
});

it('does not fetch arbitrary unreviewed identifiers or refresh an operator-revoked client', function () {
    expect(fn () => app(McpCimdResolver::class)->resolve('https://unreviewed.example.com/client.json'))
        ->toThrow(McpOAuthException::class);
    expect($this->origin->requests('dns'))->toBe([])->and($this->origin->requests())->toBe([]);
    $client = app(McpCimdResolver::class)->resolve($this->origin->url()->value);
    $client->forceFill(['revoked' => true])->save();
    expect(fn () => app(McpCimdResolver::class)->resolve($this->origin->url()->value))->toThrow(McpOAuthException::class, 'invalid_client');
    expect($this->origin->requests())->toHaveCount(1);
});
