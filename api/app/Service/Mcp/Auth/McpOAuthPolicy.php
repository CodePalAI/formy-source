<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpOAuthPolicyState;
use App\Service\Mcp\Clients\McpClientProfile;
use App\Service\Mcp\Clients\McpClientProfiles;

final readonly class McpOAuthPolicy
{
    public function __construct(private McpOAuthConfig $config, private McpClientProfiles $profiles)
    {
    }

    public function assertActive(): int
    {
        $state = $this->published();
        if ($state->phase !== 'active') {
            throw new McpOAuthException('temporarily_unavailable', 503);
        }

        return $state->revision;
    }

    /** Enrollment may precede activation; publication itself is always explicit. */
    public function assertProfile(McpClientProfile $profile): void
    {
        $state = $this->published();
        if (! in_array($state->phase, ['active', 'quiesced'], true)
            || ($state->profile_fingerprints[$profile->id] ?? null) !== $profile->fingerprint()) {
            throw new McpOAuthException('invalid_client', 401);
        }
    }

    private function published(): McpOAuthPolicyState
    {
        $state = McpOAuthPolicyState::query()->find('issuer');
        if (! $state || $state->policy_version !== McpPrincipalValidator::POLICY_VERSION
            || $state->issuer !== $this->config->issuer() || $state->resource !== $this->config->resource()
            || $state->revision < 1 || $state->profile_fingerprints !== $this->profiles->fingerprints()) {
            throw new McpOAuthException('temporarily_unavailable', 503);
        }

        return $state;
    }
}
