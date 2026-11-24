<?php

use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Clients\McpClientMetadata;
use App\Service\Mcp\Clients\McpClientMetadataUrl;
use App\Service\Mcp\Clients\McpClientConfiguration;
use App\Service\Mcp\Clients\McpClientProfile;
use App\Service\Mcp\Clients\McpClientProfiles;
use App\Service\Mcp\Clients\McpClientRedirects;
use App\Service\Mcp\Clients\McpClientRegistrationMode;
use Illuminate\Config\Repository;

it('requires an explicitly installed metadata identifier and its exact port spelling', function () {
    $url = McpClientMetadataUrl::from('https://claude.ai/oauth/claude-code-client-metadata');
    expect(fn () => (new McpClientProfiles())->forCimd($url))->toThrow(McpOAuthException::class);
    $profiles = new McpClientProfiles(McpClientProfile::documentedPublicClients());

    expect($profiles->forCimd($url)->id)->toBe('claude-code');
    expect(fn () => $profiles->forCimd(McpClientMetadataUrl::from('https://claude.ai:443/oauth/claude-code-client-metadata')))
        ->toThrow(McpOAuthException::class);
    expect(fn () => $profiles->forCimd(McpClientMetadataUrl::from('https://claude.ai:8443/oauth/claude-code-client-metadata')))
        ->toThrow(McpOAuthException::class);
    expect($profiles->forCimd(McpClientMetadataUrl::from('https://claude.ai/oauth/mcp-oauth-client-metadata'))->id)
        ->toBe('claude-hosted');
    expect($profiles->get('claude-hosted')->cimdIdentifiers)->toBe(['https://claude.ai/oauth/mcp-oauth-client-metadata'])
        ->and($profiles->get('vscode')->cimdIdentifiers)->toBe([])
        ->and($profiles->get('cursor-desktop')->cimdIdentifiers)->toBe([]);
});

// Verbatim copies of the documents each vendor serves at its client_id URL.
function publishedClientMetadataDocuments(): array
{
    return [
        'claude-hosted' => '{"client_id":"https://claude.ai/oauth/mcp-oauth-client-metadata","client_name":"Claude","client_uri":"https://claude.ai","redirect_uris":["https://claude.ai/api/mcp/auth_callback"],"grant_types":["authorization_code","refresh_token","urn:ietf:params:oauth:grant-type:jwt-bearer"],"response_types":["code"],"token_endpoint_auth_method":"none"}',
        'claude-code' => '{"client_id":"https://claude.ai/oauth/claude-code-client-metadata","client_name":"Claude Code","client_uri":"https://claude.ai","redirect_uris":["http://localhost/callback","http://127.0.0.1/callback"],"grant_types":["authorization_code","refresh_token"],"response_types":["code"],"token_endpoint_auth_method":"none"}',
        'chatgpt' => '{"client_id":"https://chatgpt.com/oauth/client.json","client_uri":"https://chatgpt.com/","redirect_uris":["https://chatgpt.com/connector_platform_oauth_redirect"],"token_endpoint_auth_method":"private_key_jwt","token_endpoint_auth_methods_supported":["none","private_key_jwt"],"grant_types":["authorization_code","refresh_token"],"response_types":["code"],"client_name":"ChatGPT","logo_uri":"https://persistent.oaistatic.com/sonic/misc/openai-logo.png","token_endpoint_auth_signing_alg":"RS256","jwks_uri":"https://chatgpt.com/oauth/jwks.json"}',
    ];
}

it('accepts the metadata document each hosted client really publishes against the production profiles', function (string $profileId) {
    $json = file_get_contents(dirname(__DIR__, 4).'/infra/terraform/mcp-client-profiles.json');
    $profiles = (new McpClientConfiguration(new Repository([
        'mcp' => ['formy' => ['clients' => ['profiles' => $json]]],
    ])))->profiles();
    $document = publishedClientMetadataDocuments()[$profileId];
    $url = McpClientMetadataUrl::from(json_decode($document)->client_id);

    $profile = $profiles->forCimd($url);
    $approved = McpClientMetadata::cimd($url, $document, $profile);

    expect($profile->id)->toBe($profileId)
        ->and($approved->registration['grant_types'])->toBe(['authorization_code', 'refresh_token'])
        ->and($approved->registration['token_endpoint_auth_method'])->toBe('none');
})->with(['claude-hosted', 'claude-code', 'chatgpt']);

it('ignores only the reviewed extra grant and still requires both supported grants', function (array $grants) {
    $url = McpClientMetadataUrl::from('https://claude.ai/oauth/mcp-oauth-client-metadata');
    $profile = (new McpClientProfiles(McpClientProfile::documentedPublicClients()))->forCimd($url);
    $document = json_decode(publishedClientMetadataDocuments()['claude-hosted']);
    $document->grant_types = $grants;

    expect(fn () => McpClientMetadata::cimd($url, json_encode($document), $profile))
        ->toThrow(McpOAuthException::class);
})->with([
    'only jwt-bearer' => [['urn:ietf:params:oauth:grant-type:jwt-bearer']],
    'no refresh grant' => [['authorization_code', 'urn:ietf:params:oauth:grant-type:jwt-bearer']],
    'client credentials' => [['authorization_code', 'refresh_token', 'client_credentials']],
    'duplicate jwt-bearer' => [['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'urn:ietf:params:oauth:grant-type:jwt-bearer']],
]);

it('selects a dynamic profile by exact allowed callbacks and method not a caller supplied brand', function (string $uri, string $expected) {
    $profiles = new McpClientProfiles(McpClientProfile::documentedPublicClients());
    expect($profiles->forDynamic([$uri], 'none')->id)->toBe($expected);
})->with([
    ['http://localhost:8787/callback', 'cursor-desktop'],
    ['https://claude.ai/api/mcp/auth_callback', 'claude-hosted'],
    ['https://claude.com/api/mcp/auth_callback', 'claude-hosted'],
    ['https://chatgpt.com/connector_platform_oauth_redirect', 'chatgpt'],
    ['http://127.0.0.1:45678', 'vscode'],
    ['https://vscode.dev/redirect', 'vscode'],
    ['https://www.cursor.com/agents/mcp/oauth/callback', 'cursor-web'],
]);

it('registers the claude.ai connector, which sends both its claude.ai and claude.com callbacks and every advertised scope', function () {
    $callbacks = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
    $profile = (new McpClientProfiles(McpClientProfile::documentedPublicClients()))->forDynamic($callbacks, 'none');
    $approved = McpClientMetadata::registered((object) [
        'client_name' => 'Claude',
        'redirect_uris' => $callbacks,
        'grant_types' => ['authorization_code', 'refresh_token'],
        'response_types' => ['code'],
        'token_endpoint_auth_method' => 'none',
        'scope' => 'mcp:use context.read account.read workspaces.read forms.metadata.read submissions.read data.export',
    ], $profile, McpClientRegistrationMode::Dynamic);

    expect($profile->id)->toBe('claude-hosted')
        ->and($approved->registration['redirect_uris'])->toBe($callbacks)
        ->and($approved->registration['token_endpoint_auth_method'])->toBe('none');
});

it('rejects ambiguous shared native callback profiles instead of guessing the local application', function () {
    $profiles = new McpClientProfiles([
        new McpClientProfile('ephemeral-local', 'native', ['http://localhost/callback'], dynamic: true, localhostPorts: true),
        new McpClientProfile('fixed-local', 'native', ['http://localhost:8787/callback'], dynamic: true),
    ]);
    expect(fn () => $profiles->forDynamic(['http://localhost:8787/callback'], 'none'))->toThrow(McpOAuthException::class);
});

it('keeps cursor localhost exact while the explicitly approved code profile permits ephemeral ports', function () {
    $profiles = new McpClientProfiles(McpClientProfile::documentedPublicClients());
    expect($profiles->get('cursor-desktop')->acceptsRedirect('http://localhost:8787/callback'))->toBeTrue()
        ->and($profiles->get('cursor-desktop')->acceptsRedirect('http://localhost:8788/callback'))->toBeFalse()
        ->and($profiles->get('claude-code')->acceptsRedirect('http://localhost:8788/callback'))->toBeTrue()
        ->and($profiles->get('claude-code')->acceptsRedirect('http://127.0.0.1:8788/callback'))->toBeTrue()
        ->and($profiles->get('claude-code')->acceptsRedirect('http://[::1]:8788/callback'))->toBeFalse()
        ->and($profiles->get('claude-code')->acceptsRedirect('http://localhost:8788/callback/'))->toBeFalse();
});

it('preserves RFC8252 IPv6 port flexibility without changing the literal host or path', function () {
    expect(McpClientRedirects::matches(['http://[::1]/callback'], 'http://[::1]:34567/callback', true))->toBeTrue()
        ->and(McpClientRedirects::matches(['http://[::1]/callback'], 'http://127.0.0.1:34567/callback', true))->toBeFalse();
});

it('rejects callback host path query and encoding confusion', function (string $uri) {
    expect(fn () => McpClientRedirects::assertSyntax($uri, true))->toThrow(McpOAuthException::class);
})->with([
    'http://localhost.evil.com/callback', 'http://localhost./callback', 'http://127.1/callback',
    'http://0.0.0.0/callback', 'http://[::ffff:127.0.0.1]/callback', 'http://localhost:/callback',
    'http://localhost:00080/callback', 'http://localhost:0/callback', 'http://localhost:65536/callback',
    'http://localhost/callback?code=injected', 'http://localhost/callback#fragment',
    'http://localhost/%63allback', 'http://localhost/a/../callback', 'http://user@localhost/callback',
    'https://callback.example.com\\@localhost/callback', "http://localhost/callback\r\n",
]);

it('refuses duplicate identifier profiles and unqualified plural-method negotiation', function () {
    $profile = McpClientProfile::documentedPublicClients()[0];
    expect(fn () => new McpClientProfiles([$profile, $profile]))->toThrow(InvalidArgumentException::class);
    expect(fn () => new McpClientProfile(
        'not-openai',
        'web',
        ['https://callback.example.com/callback'],
        cimdIdentifiers: ['https://client.example.com/client.json'],
        openAiPluralMethods: true
    ))->toThrow(InvalidArgumentException::class);
    expect(fn () => new McpClientProfile(
        'not-openai-path',
        'web',
        ['https://chatgpt.com/callback'],
        cimdIdentifiers: ['https://chatgpt.com/arbitrary.json'],
        openAiPluralMethods: true
    ))->toThrow(InvalidArgumentException::class);
});

it('keeps the production client allowlist aligned with the reviewed public profiles and bounded scopes', function () {
    $path = dirname(__DIR__, 4).'/infra/terraform/mcp-client-profiles.json';
    $json = file_get_contents($path);
    expect($json)->toBeString()->and(strlen($json))->toBeLessThanOrEqual(65536);

    $configuration = new McpClientConfiguration(new Repository([
        'mcp' => ['formy' => ['clients' => ['profiles' => $json]]],
    ]));
    $configured = [];
    foreach (json_decode($json, true, flags: JSON_THROW_ON_ERROR) as $definition) {
        $configured[$definition['id']] = $configuration->profiles()->get($definition['id']);
    }
    $documented = [];
    foreach (McpClientProfile::documentedPublicClients() as $profile) {
        $documented[$profile->id] = $profile;
    }
    ksort($configured);
    ksort($documented);

    expect(array_keys($configured))->toBe(array_keys($documented));

    $scopeCeiling = [
        'mcp:use', 'context.read', 'account.read', 'workspaces.read',
        'forms.metadata.read', 'forms.history.read', 'integrations.read',
        'submissions.read', 'submissions.aggregate', 'data.sensitive.read',
        'forms.drafts.write', 'forms.publish', 'forms.delete', 'data.export',
        'artifacts.read', 'operations.read', 'operations.cancel',
    ];

    foreach ($configured as $id => $profile) {
        $reviewed = $documented[$id];
        expect($profile)->toBeInstanceOf(McpClientProfile::class)
            ->and($profile->applicationType)->toBe($reviewed->applicationType)
            ->and($profile->redirectUris)->toBe($reviewed->redirectUris)
            ->and($profile->tokenEndpointAuthMethod)->toBe($reviewed->tokenEndpointAuthMethod)
            ->and($profile->cimdIdentifiers)->toBe($reviewed->cimdIdentifiers)
            ->and($profile->dynamic)->toBe($reviewed->dynamic)
            ->and($profile->localhostPorts)->toBe($reviewed->localhostPorts)
            ->and($profile->openAiPluralMethods)->toBe($reviewed->openAiPluralMethods)
            ->and($profile->maxClients)->toBe($reviewed->maxClients)
            ->and($profile->maxClients)->toBe($profile->dynamic ? 1000 : 20)
            ->and($profile->scopeCeiling)->toBe($scopeCeiling);
    }
});
