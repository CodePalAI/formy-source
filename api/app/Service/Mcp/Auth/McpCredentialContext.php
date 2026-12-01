<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpOAuthPrincipal;
use App\Models\User;
use Illuminate\Http\Request;

final readonly class McpCredentialContext implements McpPolicyContext
{
    public const REQUEST_ATTRIBUTE = 'mcp.credential_context';

    private McpPolicySnapshot $policy;

    public function __construct(
        private McpPrincipalState $state,
        public string $tokenId,
        public string $familyId,
        public array $tokenScopes,
    ) {
        $this->policy = new McpPolicySnapshot($state, $tokenScopes);
    }

    public static function fromRequest(Request $request): self
    {
        $context = $request->attributes->get(self::REQUEST_ATTRIBUTE);
        if (! $context instanceof self) {
            throw new McpOAuthException('invalid_token', 401);
        }

        return $context;
    }

    public function actor(): User
    {
        return $this->policy->actor();
    }

    public function principal(): McpOAuthPrincipal
    {
        return clone $this->state->principal;
    }

    public function grants(): McpGrantSet
    {
        return $this->policy->grants();
    }

    public function scopeCeiling(): array
    {
        return $this->tokenScopes;
    }

    public function authorityFingerprint(): string
    {
        return $this->policy->fingerprint();
    }

    public function identifiers(): array
    {
        return $this->policy->identifiers();
    }
}
