<?php

use App\Models\Mcp\McpOAuthClient;
use App\Service\Mcp\Clients\McpClientConfiguration;
use App\Service\Mcp\Clients\McpClientProfiles;
use Illuminate\Config\Repository;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpReadRuntime;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpReadRuntime::configure();
    config(['mcp.formy.oauth.registration_enabled' => true]);
    $json = file_get_contents(dirname(base_path()).'/infra/terraform/mcp-client-profiles.json');
    app()->instance(McpClientProfiles::class, (new McpClientConfiguration(new Repository([
        'mcp' => ['formy' => ['clients' => ['profiles' => $json]]],
    ])))->profiles());
    McpOAuth::publishProfiles();
});

it('advertises only scopes the production client profiles can be granted', function () {
    $advertised = $this->getJson('/.well-known/oauth-authorization-server')->assertOk()->json('scopes_supported');

    expect($this->getJson('/.well-known/oauth-protected-resource/mcp')->assertOk()->json('scopes_supported'))->toBe($advertised)
        ->and($advertised[0])->toBe('mcp:use')
        ->and($advertised)->toEqualCanonicalizing(app(McpClientProfiles::class)->get('claude-hosted')->scopeCeiling);
});

it('registers the claude.ai connector exactly as it registers itself: both callbacks and every advertised scope', function () {
    $advertised = $this->getJson('/.well-known/oauth-authorization-server')->assertOk()->json('scopes_supported');

    $client = $this->postJson('/mcp/oauth/register', [
        'client_name' => 'Claude',
        'redirect_uris' => ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'],
        'grant_types' => ['authorization_code', 'refresh_token'],
        'response_types' => ['code'],
        'token_endpoint_auth_method' => 'none',
        'scope' => implode(' ', $advertised),
    ])->assertCreated()->json();

    expect($client['scope'])->toBe(implode(' ', $advertised))
        ->and($client)->not->toHaveKey('client_secret')
        ->and(McpOAuthClient::query()->findOrFail($client['client_id'])->scopes)->toBe($advertised);
});
