<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;
use InvalidArgumentException;

final readonly class McpClientProfiles
{
    /** @var array<string,McpClientProfile> */
    private array $profiles;

    /** @param list<McpClientProfile> $profiles */
    public function __construct(array $profiles = [])
    {
        if (! array_is_list($profiles) || count($profiles) > 64) {
            throw new InvalidArgumentException('Invalid MCP client profile collection.');
        }
        $indexed = [];
        $identifiers = [];
        foreach ($profiles as $profile) {
            if (! $profile instanceof McpClientProfile || isset($indexed[$profile->id])
                || array_intersect($profile->cimdIdentifiers, $identifiers)) {
                throw new InvalidArgumentException('Duplicate or invalid MCP client profile.');
            }
            $indexed[$profile->id] = $profile;
            $identifiers = [...$identifiers, ...$profile->cimdIdentifiers];
        }
        $this->profiles = $indexed;
    }

    public function get(string $id): ?McpClientProfile
    {
        return $this->profiles[$id] ?? null;
    }

    public function fingerprints(): array
    {
        $fingerprints = array_map(static fn (McpClientProfile $profile): string => $profile->fingerprint(), $this->profiles);
        ksort($fingerprints, SORT_STRING);

        return $fingerprints;
    }

    public function supportsCimd(): bool
    {
        foreach ($this->profiles as $profile) {
            if ($profile->cimdIdentifiers !== []) {
                return true;
            }
        }

        return false;
    }

    /**
     * Scopes at least one installed profile can be granted, in canonical order.
     * Clients such as Claude.ai request every advertised scope at registration
     * and authorization, and a scope above the profile ceiling is refused there.
     *
     * @return list<string>
     */
    public function grantableScopes(): array
    {
        $known = McpClientScopes::known();
        if ($this->profiles === []) {
            return $known;
        }
        $grantable = [];
        foreach ($this->profiles as $profile) {
            $grantable = [...$grantable, ...($profile->scopeCeiling ?? $known)];
        }

        return array_values(array_intersect($known, $grantable));
    }

    public function forCimd(McpClientMetadataUrl $url): McpClientProfile
    {
        foreach ($this->profiles as $profile) {
            if ($profile->acceptsIdentifier($url)) {
                return $profile;
            }
        }

        throw new McpOAuthException('invalid_client_metadata');
    }

    /** @param list<string> $redirectUris */
    public function forDynamic(array $redirectUris, string $method): McpClientProfile
    {
        if (! array_is_list($redirectUris) || $redirectUris === [] || count($redirectUris) > 5) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        $matches = [];
        foreach ($this->profiles as $profile) {
            if (! $profile->dynamic || $profile->tokenEndpointAuthMethod !== $method || $redirectUris === []) {
                continue;
            }
            $matched = true;
            foreach ($redirectUris as $uri) {
                if (! is_string($uri) || ! $profile->acceptsRedirect($uri)) {
                    $matched = false;
                    break;
                }
            }
            if ($matched) {
                $matches[] = $profile;
            }
        }
        if (count($matches) !== 1) {
            throw new McpOAuthException('invalid_client_metadata');
        }

        return $matches[0];
    }
}
