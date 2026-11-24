<?php

use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Clients\McpClientMetadata;
use App\Service\Mcp\Clients\McpClientMetadataUrl;
use App\Service\Mcp\Clients\McpClientProfile;
use App\Service\Mcp\Clients\McpClientProfiles;

function clientMetadataFixture(string $name = 'claude-code'): string
{
    return file_get_contents(__DIR__.'/../../fixtures/McpClients/'.$name.'-client.json');
}

function parseClientMetadata(string $json, string $profileId = 'claude-code'): McpClientMetadata
{
    $profile = (new McpClientProfiles(McpClientProfile::documentedPublicClients()))->get($profileId);

    return McpClientMetadata::cimd(McpClientMetadataUrl::from($profile->cimdIdentifiers[0]), $json, $profile);
}

it('qualifies the observed public Claude Code document without fetching auxiliary references', function () {
    $metadata = parseClientMetadata(clientMetadataFixture());

    expect($metadata->protocolId)->toBe('https://claude.ai/oauth/claude-code-client-metadata')
        ->and($metadata->registration)->toBe([
            'client_name' => 'Claude Code',
            'redirect_uris' => ['http://127.0.0.1/callback', 'http://localhost/callback'],
            'token_endpoint_auth_method' => 'none',
            'grant_types' => ['authorization_code', 'refresh_token'],
            'response_types' => ['code'],
            'application_type' => 'native',
        ])
        ->and($metadata->fingerprint())->toMatch('/^[a-f0-9]{64}$/')
        ->and(json_encode($metadata->snapshot()))->not->toContain('client_uri');
});

it('selects public none only through the explicit observed OpenAI plural-method profile', function () {
    $metadata = parseClientMetadata(clientMetadataFixture('chatgpt'), 'chatgpt');

    expect($metadata->registration['token_endpoint_auth_method'])->toBe('none')
        ->and($metadata->declaredMethods)->toBe(['none', 'private_key_jwt'])
        ->and(json_encode($metadata->snapshot()))->not->toContain('jwks_uri', 'logo_uri', 'oaistatic', 'client_uri');
});

it('canonicalizes metadata set ordering but fingerprints security and presented-name changes', function () {
    $original = parseClientMetadata(clientMetadataFixture());
    $raw = json_decode(clientMetadataFixture(), false, 8, JSON_THROW_ON_ERROR);
    $raw->redirect_uris = array_reverse($raw->redirect_uris);
    $raw->grant_types = array_reverse($raw->grant_types);
    expect(parseClientMetadata(json_encode($raw))->fingerprint())->toBe($original->fingerprint());
    $raw->client_name = 'A different self-asserted name';
    expect(parseClientMetadata(json_encode($raw))->fingerprint())->not->toBe($original->fingerprint());
});

it('rejects malformed unknown duplicate identity-confused or unbounded documents', function (string $json) {
    expect(fn () => parseClientMetadata($json))->toThrow(McpOAuthException::class, 'invalid_client_metadata');
})->with([
    '', '{', '[]', 'null', '"client"', '{}',
    '{"client_id":"one","client_id":"two"}',
    '{"client_id":"one","clie\\u006et_id":"two"}',
    str_repeat(' ', 5121),
    '{"nested":'.str_repeat('[', 12).'0'.str_repeat(']', 12).'}',
]);

it('rejects forbidden registration mutations rather than silently defaulting', function (string $key, mixed $value) {
    $raw = json_decode(clientMetadataFixture(), false, 8, JSON_THROW_ON_ERROR);
    $raw->{$key} = $value;
    expect(fn () => parseClientMetadata(json_encode($raw, JSON_THROW_ON_ERROR)))->toThrow(McpOAuthException::class);
})->with([
    ['client_id', 'https://claude.ai:443/oauth/claude-code-client-metadata'],
    ['client_id', 'https://attacker.example.com/client.json'],
    ['client_name', ''], ['client_name', '<b>Trusted</b>'], ['client_name', "name\ninjected"],
    ['client_name', str_repeat('x', 161)], ['redirect_uris', []],
    ['redirect_uris', ['http://localhost/callback', 'http://localhost/callback']],
    ['redirect_uris', ['https://attacker.example.com/callback']],
    ['redirect_uris', (object) ['0' => 'http://localhost/callback']],
    ['grant_types', ['authorization_code']], ['grant_types', ['authorization_code', 'client_credentials']],
    ['response_types', ['token']], ['application_type', 'web'], ['application_type', null],
    ['token_endpoint_auth_method', 'private_key_jwt'], ['token_endpoint_auth_method', 'client_secret_post'],
    ['token_endpoint_auth_methods_supported', ['none', 'private_key_jwt']],
    ['client_secret', 'forbidden'], ['client_secret_expires_at', 0], ['jwks', (object) ['keys' => []]],
    ['unknown_extension', true], ['scope', null], ['scope', "mcp:use\nadmin"],
    ['logo_uri', 'file:///private'], ['logo_uri', 'https://user:secret@image.example.com/logo.png'],
    ['token_endpoint_auth_signing_alg', 'HS256'],
]);

it('rejects an equivalent duplicate on an otherwise valid document', function () {
    $json = clientMetadataFixture();
    $json = substr($json, 0, strrpos($json, '}')).',"clie\\u006et_id":"https://claude.ai/oauth/claude-code-client-metadata"}';
    expect(fn () => parseClientMetadata($json))->toThrow(McpOAuthException::class);
});

it('does not downgrade a singular-only private key declaration or expand the supported method set', function (mixed $methods) {
    $raw = json_decode(clientMetadataFixture('chatgpt'), false, 8, JSON_THROW_ON_ERROR);
    if ($methods === null) {
        unset($raw->token_endpoint_auth_methods_supported);
    } else {
        $raw->token_endpoint_auth_methods_supported = $methods;
    }
    expect(fn () => parseClientMetadata(json_encode($raw), 'chatgpt'))->toThrow(McpOAuthException::class);
})->with([[null], [['private_key_jwt']], [['none']], [['none', 'client_secret_basic']], [['none', 'none']]]);

it('normalizes only server-profile defaults for a controlled dynamic registration', function () {
    $raw = json_decode(clientMetadataFixture(), false, 8, JSON_THROW_ON_ERROR);
    unset($raw->client_id);
    $profile = (new McpClientProfiles(McpClientProfile::documentedPublicClients()))->get('claude-code');
    $metadata = McpClientMetadata::registered($raw, $profile);
    expect($metadata->protocolId)->toBeNull()->and($metadata->registration['application_type'])->toBe('native');
    $raw->client_id = 'caller-assigned-id';
    expect(fn () => McpClientMetadata::registered($raw, $profile))->toThrow(McpOAuthException::class);
});
