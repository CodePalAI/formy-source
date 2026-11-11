<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Schemas\JsonValue;
use InvalidArgumentException;

final readonly class McpClientProfile
{
    /**
     * @param list<string> $redirectUris
     * @param list<string> $cimdIdentifiers
     */
    public function __construct(
        public string $id,
        public string $applicationType,
        public array $redirectUris,
        public string $tokenEndpointAuthMethod = 'none',
        public array $cimdIdentifiers = [],
        public bool $dynamic = false,
        public bool $localhostPorts = false,
        public bool $openAiPluralMethods = false,
        public int $maxClients = 20,
        public ?array $scopeCeiling = null,
    ) {
        if (preg_match('/\A[a-zA-Z0-9_-]{1,80}\z/D', $id) !== 1
            || ! in_array($applicationType, ['web', 'native'], true)
            || ! in_array($tokenEndpointAuthMethod, ['none', 'client_secret_basic', 'client_secret_post'], true)
            || ! array_is_list($redirectUris) || count($redirectUris) < 1 || count($redirectUris) > 5
            || ! array_is_list($cimdIdentifiers) || count($cimdIdentifiers) > 5
            || ($applicationType === 'native' && $tokenEndpointAuthMethod !== 'none')
            || ($cimdIdentifiers !== [] && $tokenEndpointAuthMethod !== 'none')
            || ($localhostPorts && $applicationType !== 'native') || $maxClients < 1 || $maxClients > 1000) {
            throw new InvalidArgumentException('Invalid MCP client registration profile.');
        }
        try {
            McpClientScopes::ceiling($scopeCeiling ?? McpClientScopes::known());
            foreach ($redirectUris as $uri) {
                if (! is_string($uri)) {
                    throw new McpOAuthException('invalid_client_metadata');
                }
                McpClientRedirects::assertSyntax($uri, $applicationType === 'native');
            }
            foreach ($cimdIdentifiers as $identifier) {
                if (! is_string($identifier)) {
                    throw new McpOAuthException('invalid_client_metadata');
                }
                McpClientMetadataUrl::from($identifier);
            }
        } catch (McpOAuthException) {
            throw new InvalidArgumentException('Invalid MCP client registration profile.');
        }
        if (count(array_unique($redirectUris)) !== count($redirectUris)
            || count(array_unique($cimdIdentifiers)) !== count($cimdIdentifiers)
            || ($openAiPluralMethods && ($tokenEndpointAuthMethod !== 'none' || $cimdIdentifiers === []
                || array_filter($cimdIdentifiers, fn (string $id): bool => preg_match(
                    '~\Ahttps://chatgpt\.com/oauth/(?:[a-zA-Z0-9_-]{1,128}/)?client\.json\z~D',
                    $id
                ) !== 1)))) {
            throw new InvalidArgumentException('Invalid MCP client registration profile.');
        }
    }

    public function acceptsIdentifier(McpClientMetadataUrl $url): bool
    {
        return in_array($url->value, $this->cimdIdentifiers, true);
    }

    public function acceptsRedirect(string $uri): bool
    {
        return McpClientRedirects::matches($this->redirectUris, $uri, $this->applicationType === 'native', $this->localhostPorts);
    }

    public function fingerprint(): string
    {
        return hash('sha256', JsonValue::canonical((object) [
            'version' => 2,
            'id' => $this->id,
            'application_type' => $this->applicationType,
            'redirect_uris' => $this->redirectUris,
            'method' => $this->tokenEndpointAuthMethod,
            'cimd_identifiers' => $this->cimdIdentifiers,
            'dynamic' => $this->dynamic,
            'localhost_ports' => $this->localhostPorts,
            'openai_plural_methods' => $this->openAiPluralMethods,
            'max_clients' => $this->maxClients,
            'scope_ceiling' => $this->scopeCeiling,
        ]));
    }

    /** Definitions only: callers must explicitly install their reviewed selection. */
    public static function documentedPublicClients(): array
    {
        return [
            new self(
                'claude-code',
                'native',
                ['http://localhost/callback', 'http://127.0.0.1/callback'],
                cimdIdentifiers: ['https://claude.ai/oauth/claude-code-client-metadata'],
                localhostPorts: true
            ),
            new self(
                'chatgpt',
                'web',
                ['https://chatgpt.com/connector_platform_oauth_redirect'],
                cimdIdentifiers: ['https://chatgpt.com/oauth/client.json'],
                dynamic: true,
                openAiPluralMethods: true,
                maxClients: 1000
            ),
            // Claude.ai (web, Desktop and mobile) prefers its metadata document whenever the
            // authorization server advertises CIMD, and falls back to DCR otherwise.
            new self(
                'claude-hosted',
                'web',
                ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'],
                cimdIdentifiers: ['https://claude.ai/oauth/mcp-oauth-client-metadata'],
                dynamic: true,
                maxClients: 1000
            ),
            new self('vscode', 'native', ['http://127.0.0.1:33418', 'https://vscode.dev/redirect'], dynamic: true, maxClients: 1000),
            new self('cursor-desktop', 'native', ['http://localhost:8787/callback'], dynamic: true, maxClients: 1000),
            new self('cursor-web', 'web', ['https://www.cursor.com/agents/mcp/oauth/callback'], dynamic: true, maxClients: 1000),
        ];
    }
}
