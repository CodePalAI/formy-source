<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpExecutionGrant;
use App\Models\User;

/** Worker policy view for one already-admitted operation; never HTTP authentication. */
final readonly class McpExecutionContext implements McpPolicyContext
{
    private McpPolicySnapshot $policy;

    public string $grantId;

    public string $operationId;

    private array $scopes;

    private string $binding;

    public function __construct(McpPrincipalState $state, McpExecutionGrant $grant)
    {
        $this->policy = new McpPolicySnapshot($state, $grant->scope_ceiling);
        $this->grantId = $grant->id;
        $this->operationId = $grant->operation_id;
        $this->scopes = $grant->scope_ceiling;
        $this->binding = $grant->binding_hash;
    }

    public function actor(): User
    {
        return $this->policy->actor();
    }

    public function identifiers(): array
    {
        return $this->policy->identifiers();
    }

    public function grants(): McpGrantSet
    {
        return $this->policy->grants();
    }

    public function scopeCeiling(): array
    {
        return $this->scopes;
    }

    public function originAuthorityFingerprint(): string
    {
        return $this->policy->fingerprint();
    }

    public function authorityFingerprint(): string
    {
        return hash('sha256', json_encode([
            'authority' => $this->originAuthorityFingerprint(),
            'execution_grant' => $this->grantId,
            'operation' => $this->operationId,
            'binding' => $this->binding,
        ], JSON_THROW_ON_ERROR));
    }
}
