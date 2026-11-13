<?php

namespace App\Service\Mcp\Clients;

use App\Models\Mcp\Clients\McpClientIdentity;
use App\Models\Mcp\Clients\McpClientMetadataVersion;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOAuthPolicy;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\JsonValue;
use Illuminate\Support\Str;

final readonly class McpClientIdentifiers
{
    public function __construct(private McpOAuthConfig $config, private McpClientProfiles $profiles, private McpOAuthPolicy $policy)
    {
    }

    public static function key(string $issuer, string $protocolId): string
    {
        return hash('sha256', $issuer."\0".$protocolId);
    }

    /** Identity only: retained versions remain identifiable for RFC7009, never authenticatable. */
    public function protocolId(McpOAuthClient $client): string
    {
        $stored = McpOAuthClient::query()->whereKey($client->id)->first(['id', 'protocol_client_id']);
        $version = McpClientMetadataVersion::query()->find($client->id);
        if (! $stored) {
            throw new McpOAuthException('invalid_client', 401);
        }
        if ($stored->protocol_client_id === null && $version === null) {
            return $stored->id;
        }
        if (! is_string($stored->protocol_client_id) || ! $version
            || $version->protocol_client_id !== $stored->protocol_client_id) {
            throw new McpOAuthException('invalid_client', 401);
        }

        return $stored->protocol_client_id;
    }

    public function findActiveProtocol(string $protocolId): ?McpOAuthClient
    {
        $client = $this->findRevocationClient($protocolId);
        if (! $client || $client->revoked) {
            return null;
        }
        try {
            $this->assertCurrent($client);
        } catch (McpOAuthException $exception) {
            if ($exception->error !== 'invalid_client' || $exception->status !== 401) {
                throw $exception;
            }

            return null;
        }

        return $client;
    }

    /** Registered identity only, including retired versions; cannot confer live authorization. */
    public function findRevocationClient(string $protocolId): ?McpOAuthClient
    {
        if ($protocolId === '' || strlen($protocolId) > 2048) {
            return null;
        }
        if (Str::isUuid($protocolId)) {
            $client = McpOAuthClient::query()->find($protocolId);
        } else {
            $identity = $this->identity($protocolId);
            $client = $identity?->current_client_id
                ? McpOAuthClient::query()->find($identity->current_client_id) : null;
        }
        if (! $client || $client->provider !== McpOAuthPrincipal::PROVIDER) {
            return null;
        }
        try {
            if ($this->protocolId($client) !== $protocolId) {
                return null;
            }
        } catch (McpOAuthException $exception) {
            if ($exception->error !== 'invalid_client' || $exception->status !== 401) {
                throw $exception;
            }

            return null;
        }

        return $client;
    }

    public function assertCurrent(McpOAuthClient $client): void
    {
        $client = McpOAuthClient::query()->find($client->id);
        if (! $client || $client->revoked || $client->provider !== McpOAuthPrincipal::PROVIDER) {
            throw new McpOAuthException('invalid_client', 401);
        }
        $protocolId = $this->protocolId($client);
        if ($protocolId === $client->id && $client->protocol_client_id === null) {
            return;
        }
        $identity = $this->identity($protocolId);
        $version = McpClientMetadataVersion::query()->find($client->id);
        $profile = $version ? $this->profiles->get($version->profile_id) : null;
        if (! $identity || $identity->state !== 'active' || $identity->current_client_id !== $client->id
            || ! $version || $version->identity_id !== $identity->id || $version->version !== $identity->version
            || $version->issuer !== $this->config->issuer() || ! $profile
            || $client->registration_profile !== $profile->id
            || McpClientRegistrationMode::tryFrom($version->registration_mode) === null
            || ($version->registration_mode === McpClientRegistrationMode::Cimd->value && $client->confidential())
            || ! hash_equals($profile->fingerprint(), $version->profile_fingerprint)) {
            throw new McpOAuthException('invalid_client', 401);
        }
        $this->policy->assertProfile($profile);
        $snapshot = $version->snapshot;
        $registration = is_array($snapshot) ? ($snapshot['registration'] ?? null) : null;
        if (! is_array($registration) || ($snapshot['protocol_id'] ?? null) !== $protocolId
            || ($snapshot['profile_id'] ?? null) !== $profile->id
            || ($snapshot['registration_mode'] ?? null) !== $version->registration_mode
            || ($snapshot['profile_fingerprint'] ?? null) !== $profile->fingerprint()) {
            throw new McpOAuthException('invalid_client', 401);
        }
        $stored = $client->only(['redirect_uris', 'token_endpoint_auth_method', 'grant_types', 'application_type']);
        $stored['client_name'] = $client->name;
        $stored['response_types'] = ['code'];
        try {
            $snapshot['registration'] = (object) $registration;
            if (JsonValue::canonical((object) $stored) !== JsonValue::canonical((object) $registration)
                || ! hash_equals($version->metadata_fingerprint, hash('sha256', JsonValue::canonical((object) $snapshot)))) {
                throw new McpOAuthException('invalid_client', 401);
            }
        } catch (ContractViolation) {
            throw new McpOAuthException('invalid_client', 401);
        }
    }

    public function identity(string $protocolId): ?McpClientIdentity
    {
        $issuer = $this->config->issuer();
        $identity = McpClientIdentity::query()->find(self::key($issuer, $protocolId));
        if ($identity && ($identity->issuer !== $issuer || $identity->protocol_client_id !== $protocolId)) {
            throw new McpOAuthException('invalid_client', 401);
        }

        return $identity;
    }

    public function binding(McpOAuthClient $client): McpClientBinding
    {
        $this->assertCurrent($client);
        $version = McpClientMetadataVersion::query()->find($client->id);

        return McpClientBinding::fromValue([
            'version' => 1,
            'client_id' => $client->id,
            'protocol_id' => $this->protocolId($client),
            'issuer' => $this->config->issuer(),
            'registration_mode' => $version?->registration_mode ?? 'legacy_operator_profile',
            'metadata_version' => $version?->version,
            'metadata_fingerprint' => $version?->metadata_fingerprint,
            'profile_fingerprint' => $version?->profile_fingerprint,
        ]);
    }

    public function assertBinding(McpClientBinding $binding): McpOAuthClient
    {
        $client = McpOAuthClient::query()->find($binding->clientId);
        if (! $client || $this->binding($client)->value() !== $binding->value()) {
            throw new McpOAuthException('invalid_client', 401);
        }

        return $client;
    }

    public function provenance(McpOAuthClient $client): array
    {
        $protocolId = $this->protocolId($client);
        $version = McpClientMetadataVersion::query()->find($client->id);

        return [
            'protocol_client_id' => $protocolId,
            'metadata_trusted' => false,
            'registration_source' => $version?->registration_mode ?? 'legacy_operator_profile',
            'metadata_origin' => $version?->registration_mode === McpClientRegistrationMode::Cimd->value
                ? McpClientMetadataUrl::from($protocolId)->origin() : null,
            'metadata_version' => $version?->version,
            'client_authentication' => $client->token_endpoint_auth_method === 'none' ? 'public_unverified' : 'registered_secret',
            'loopback_warning' => collect($client->redirect_uris)->contains(
                fn (string $uri): bool => in_array(parse_url($uri, PHP_URL_HOST), ['localhost', '127.0.0.1', '[::1]'], true)
            ),
        ];
    }

    public function allowsNativeLocalhost(McpOAuthClient $client, string $redirectUri): bool
    {
        $this->assertCurrent($client);
        if (! McpClientMetadataVersion::query()->whereKey($client->id)->exists()) {
            return false;
        }
        $profile = $this->profiles->get($client->registration_profile);
        if (! $profile || $profile->applicationType !== 'native'
            || $profile->tokenEndpointAuthMethod !== 'none'
            || $client->application_type !== 'native' || $client->token_endpoint_auth_method !== 'none' || $client->confidential()
            || parse_url($redirectUri, PHP_URL_HOST) !== 'localhost') {
            return false;
        }

        return $profile->acceptsRedirect($redirectUri)
            && McpClientRedirects::matches($client->redirect_uris, $redirectUri, true, $profile->localhostPorts);
    }
}
