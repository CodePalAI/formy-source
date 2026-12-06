<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Runtime\McpOperationConfiguration;
use Illuminate\Contracts\Config\Repository;
use InvalidArgumentException;
use JsonException;
use stdClass;

final readonly class McpClientConfiguration
{
    private const PROFILE_KEYS = [
        'id', 'application_type', 'redirect_uris', 'token_endpoint_auth_method',
        'cimd_identifiers', 'dynamic', 'localhost_ports', 'openai_plural_methods',
        'max_clients', 'scope_ceiling',
    ];

    private const LIMIT_KEYS = [
        'documentBytes', 'headerBytes', 'dnsMilliseconds', 'connectMilliseconds',
        'totalMilliseconds', 'maxAddresses', 'maxCacheSeconds', 'maxConcurrent',
        'fetchesPerMinute', 'cooldownSeconds',
    ];

    public function __construct(private Repository $config)
    {
    }

    public function configured(): bool
    {
        return $this->config->get('mcp.formy.clients.profiles') !== null;
    }

    public function required(): bool
    {
        // Match OAuth's existing truthy route gate; resource/artifact gates are strict.
        return (bool) $this->config->get('mcp.formy.oauth.enabled')
            || $this->config->get('mcp.formy.enabled') === true
            || $this->config->get('mcp.formy.artifacts.enabled') === true
            || (new McpOperationConfiguration($this->config))->modules() !== [];
    }

    public function profiles(): McpClientProfiles
    {
        $profiles = $this->config->get('mcp.formy.clients.profiles');
        if (is_string($profiles)) {
            if (strlen($profiles) > 65536) {
                throw new InvalidArgumentException('MCP client profiles exceed the configuration byte limit.');
            }
            try {
                $decoded = json_decode($profiles, false, 8, JSON_THROW_ON_ERROR);
                $this->assertUniqueKeys($profiles);
                $profiles = $decoded;
            } catch (JsonException) {
                throw new InvalidArgumentException('MCP client profiles must be a valid JSON list.');
            }
        }
        if (! is_array($profiles) || ! array_is_list($profiles) || count($profiles) > 64) {
            throw new InvalidArgumentException('MCP client profiles require an explicit bounded list.');
        }
        $result = [];
        foreach ($profiles as $profile) {
            if ($profile instanceof stdClass) {
                $profile = get_object_vars($profile);
            }
            if (! is_array($profile) || array_is_list($profile)
                || array_diff(array_keys($profile), self::PROFILE_KEYS)
                || ! isset($profile['id'], $profile['application_type'], $profile['redirect_uris'], $profile['scope_ceiling'])
                || ! is_string($profile['id']) || ! is_string($profile['application_type'])
                || ! is_array($profile['redirect_uris']) || ! is_array($profile['scope_ceiling'])) {
                throw new InvalidArgumentException('MCP client profiles require exact fields and an explicit scope ceiling.');
            }
            foreach (['dynamic', 'localhost_ports', 'openai_plural_methods'] as $key) {
                if (array_key_exists($key, $profile) && ! is_bool($profile[$key])) {
                    throw new InvalidArgumentException('MCP client profile flags must be booleans.');
                }
            }
            if ((array_key_exists('max_clients', $profile) && ! is_int($profile['max_clients']))
                || (array_key_exists('token_endpoint_auth_method', $profile) && ! is_string($profile['token_endpoint_auth_method']))
                || (array_key_exists('cimd_identifiers', $profile) && ! is_array($profile['cimd_identifiers']))) {
                throw new InvalidArgumentException('MCP client profile values must retain their declared types.');
            }
            $result[] = new McpClientProfile(
                id: $profile['id'],
                applicationType: $profile['application_type'],
                redirectUris: $profile['redirect_uris'],
                tokenEndpointAuthMethod: $profile['token_endpoint_auth_method'] ?? 'none',
                cimdIdentifiers: $profile['cimd_identifiers'] ?? [],
                dynamic: $profile['dynamic'] ?? false,
                localhostPorts: $profile['localhost_ports'] ?? false,
                openAiPluralMethods: $profile['openai_plural_methods'] ?? false,
                maxClients: $profile['max_clients'] ?? 20,
                scopeCeiling: $profile['scope_ceiling'],
            );
        }
        if (strlen(json_encode($profiles, JSON_THROW_ON_ERROR)) > 65536) {
            throw new InvalidArgumentException('MCP client profiles exceed the configuration byte limit.');
        }

        return new McpClientProfiles($result);
    }

    public function limits(): McpClientMetadataLimits
    {
        $limits = $this->config->get('mcp.formy.clients.metadata_limits', []);
        if (! is_array($limits) || array_diff(array_keys($limits), self::LIMIT_KEYS)
            || count(array_filter($limits, is_int(...))) !== count($limits)) {
            throw new InvalidArgumentException('MCP metadata limits require exact integer configuration fields.');
        }

        return new McpClientMetadataLimits(...$limits);
    }

    public function cacheStore(): string
    {
        $store = $this->config->get('mcp.formy.clients.cache_store');
        if (! is_string($store) || preg_match('/\A[a-zA-Z0-9_-]{1,80}\z/D', $store) !== 1
            || ! is_array($this->config->get('cache.stores.'.$store))) {
            throw new InvalidArgumentException('MCP client metadata requires an explicitly named configured shared cache.');
        }

        return $store;
    }

    public function signature(): string
    {
        return hash('sha256', json_encode([
            'clients' => $this->config->get('mcp.formy.clients'),
            'cache' => $this->config->get('cache.stores.'.$this->cacheStore()),
            'cache_prefix' => $this->config->get('cache.prefix'),
        ], JSON_THROW_ON_ERROR));
    }

    private function assertUniqueKeys(string $json): void
    {
        if (preg_match_all('/"(?:[^"\\\\]|\\\\.)*"|[{}\[\]:]/s', $json, $matches) === false) {
            throw new InvalidArgumentException('MCP client profile keys could not be validated.');
        }
        $objects = [];
        foreach ($matches[0] as $index => $token) {
            if ($token === '{' || $token === '[') {
                $objects[] = $token === '{' ? [] : null;
            } elseif ($token === '}' || $token === ']') {
                array_pop($objects);
            } elseif ($token[0] === '"' && ($matches[0][$index + 1] ?? null) === ':') {
                $key = json_decode($token, true, 2, JSON_THROW_ON_ERROR);
                $current = array_key_last($objects);
                if ($current === null || ! is_array($objects[$current]) || isset($objects[$current][$key])) {
                    throw new InvalidArgumentException('MCP client profiles contain ambiguous duplicate keys.');
                }
                $objects[$current][$key] = true;
            }
        }
    }
}
