<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpConsent;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Models\User;
use App\Service\Auth\AuthorizationRevision;

final class McpPrincipalValidator
{
    public const POLICY_VERSION = 3;

    public function __construct(private McpOAuthConfig $config, private McpClientRepository $clients, private McpOAuthPolicy $policy)
    {
    }

    /** $reads: only from inside one McpCredentialValidator pass; other callers read every row live. */
    public function validate(string $principalId, string $clientId, ?McpCredentialReads $reads = null): McpPrincipalState
    {
        $this->policy->assertActive($reads);
        $principal = McpOAuthPrincipal::query()->find($principalId);
        $client = $this->clients->findActive($clientId, $reads);
        if (! $principal || ! $client instanceof McpOAuthClient || $principal->revoked_at !== null
            || $principal->client_id !== $clientId
            || $principal->resource_url !== $this->config->resource() || $principal->issuer !== $this->config->issuer()
            || ! $client->hasGrantType('authorization_code') || ! $client->hasGrantType('refresh_token')
            || ! in_array($client->token_endpoint_auth_method, ['none', 'client_secret_basic', 'client_secret_post'], true)
            || ($client->confidential() && ($client->secret_expires_at === null || $client->secret_expires_at->lte(now())))
            || ($client->confidential() === ($client->token_endpoint_auth_method === 'none'))) {
            throw new McpOAuthException('invalid_grant');
        }
        $connection = McpConnection::query()->find($principal->connection_id);
        $consent = McpConsent::query()->find($principal->consent_id);
        $actor = User::query()->find($principal->user_id);
        if (! $connection || ! $consent || ! $actor || $actor->is_blocked
            || $connection->revoked_at !== null || $connection->client_id !== $clientId
            || $connection->user_id !== $actor->id || $consent->connection_id !== $connection->id
            || $consent->version !== $connection->consent_version || $consent->expires_at->lte(now())
            || $consent->policy_version !== self::POLICY_VERSION
            || ! hash_equals($consent->actor_security_stamp, $this->actorSecurityStamp($actor))) {
            throw new McpOAuthException('invalid_grant');
        }
        $grants = McpGrantSet::restore($consent->authority);
        if (! hash_equals($consent->authority_hash, $grants->hash())) {
            throw new McpOAuthException('invalid_grant');
        }
        $grants->assertCurrentMemberships($actor);

        return new McpPrincipalState($principal, $connection, $consent, $actor, $grants);
    }

    public function actorSecurityStamp(User $actor): string
    {
        if (! AuthorizationRevision::valid($actor->security_revision)) {
            throw new McpOAuthException('invalid_grant');
        }

        return hash_hmac('sha256', json_encode([
            'id' => $actor->id,
            'security_revision' => $actor->security_revision,
            'password' => $actor->getRawOriginal('password'),
            'email' => $actor->email,
            'two_factor_enabled' => $actor->hasTwoFactorEnabled(),
            'two_factor_id' => $actor->twoFactorAuth->getKey(),
            'two_factor_secret' => $actor->twoFactorAuth->getRawOriginal('shared_secret'),
            'two_factor_enabled_at' => $actor->twoFactorAuth->getRawOriginal('enabled_at'),
            'two_factor_recovery_generated_at' => $actor->twoFactorAuth->getRawOriginal('recovery_codes_generated_at'),
        ], JSON_THROW_ON_ERROR), $this->config->encryptionKey());
    }
}
