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

    /** $reads: only from inside one McpCredentialValidator pass; the row is still read live once per pass. */
    public function assertActive(?McpCredentialReads $reads = null): int
    {
        $state = $this->published($reads);
        if ($state->phase !== 'active') {
            throw new McpOAuthException('temporarily_unavailable', 503);
        }

        return $state->revision;
    }

    /** Enrollment may precede activation; publication itself is always explicit. */
    public function assertProfile(McpClientProfile $profile, ?McpCredentialReads $reads = null): void
    {
        $state = $this->published($reads);
        if (! in_array($state->phase, ['active', 'quiesced'], true)
            || ($state->profile_fingerprints[$profile->id] ?? null) !== $profile->fingerprint()) {
            throw new McpOAuthException('invalid_client', 401);
        }
    }

    private function published(?McpCredentialReads $reads): McpOAuthPolicyState
    {
        $load = static fn (): ?McpOAuthPolicyState => McpOAuthPolicyState::query()->find('issuer');
        $state = $reads ? $reads->policy($load) : $load();
        if (! $state || $state->policy_version !== McpPrincipalValidator::POLICY_VERSION
            || $state->issuer !== $this->config->issuer() || $state->resource !== $this->config->resource()
            || $state->revision < 1 || $state->profile_fingerprints !== $this->profiles->fingerprints()) {
            throw new McpOAuthException('temporarily_unavailable', 503);
        }

        return $state;
    }
}
