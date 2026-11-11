<?php

namespace App\Service\Mcp\Auth;

use App\Models\User;

/** Shared policy values, never a credential or an execution authorization. */
final readonly class McpPolicySnapshot
{
    private array $identity;

    public function __construct(private McpPrincipalState $state, private array $scopes)
    {
        $this->identity = [
            'user_id' => $this->state->actor->id,
            'principal_id' => $this->state->principal->id,
            'client_id' => $this->state->principal->client_id,
            'connection_id' => $this->state->connection->id,
            'consent_id' => $this->state->consent->id,
            'consent_version' => $this->state->consent->version,
            'policy_version' => $this->state->consent->policy_version,
            'issuer' => $this->state->principal->issuer,
            'resource' => $this->state->principal->resource_url,
        ];
    }

    public function actor(): User
    {
        return clone $this->state->actor;
    }

    public function identifiers(): array
    {
        return $this->identity;
    }

    public function grants(): McpGrantSet
    {
        return $this->state->grants;
    }

    public function fingerprint(): string
    {
        return hash('sha256', json_encode([
            'identity' => $this->identifiers(),
            'authority' => $this->grants()->snapshot(),
            'token_scopes' => $this->scopes,
        ], JSON_THROW_ON_ERROR));
    }
}
