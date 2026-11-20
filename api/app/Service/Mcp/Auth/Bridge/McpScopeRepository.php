<?php

namespace App\Service\Mcp\Auth\Bridge;

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpRefreshFamily;
use App\Service\Mcp\Auth\McpClientRepository;
use App\Service\Mcp\Auth\McpIssuance;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpPrincipalValidator;
use App\Service\Mcp\Contracts\Grant;
use Laravel\Passport\Bridge\Scope;
use Laravel\Passport\Bridge\ScopeRepository;
use League\OAuth2\Server\Entities\ClientEntityInterface;
use League\OAuth2\Server\Entities\ScopeEntityInterface;

final class McpScopeRepository extends ScopeRepository
{
    public function __construct(
        McpClientRepository $clients,
        private McpPrincipalValidator $principals,
        private McpOAuthConfig $config,
        private McpIssuance $issuance,
    ) {
        parent::__construct($clients);
    }

    public function getScopeEntityByIdentifier(string $identifier): ?ScopeEntityInterface
    {
        return $identifier === 'mcp:use' || Grant::tryFrom($identifier) !== null ? new Scope($identifier) : null;
    }

    public function finalizeScopes(
        array $scopes,
        string $grantType,
        ClientEntityInterface $clientEntity,
        ?string $userIdentifier = null,
        ?string $authCodeId = null
    ): array {
        if ($userIdentifier === null || ! in_array($grantType, ['authorization_code', 'refresh_token'], true)) {
            throw new McpOAuthException('invalid_grant');
        }
        $clientId = $this->issuance->assertProtocolClient($clientEntity->getIdentifier());
        $this->config->assertResource($this->issuance->resource);
        $this->issuance->lockConnection($userIdentifier);
        $state = $this->principals->validate($userIdentifier, $clientId);
        $values = array_map(fn (ScopeEntityInterface $scope) => $scope->getIdentifier(), $scopes);
        $client = $this->clients->findActive($clientId);
        if (! $client || ! in_array('mcp:use', $values, true)
            || array_diff($values, $state->grants->scopes()) || array_diff($values, $client->scopes)) {
            throw new McpOAuthException('invalid_scope');
        }

        if ($grantType === 'authorization_code') {
            $code = $this->issuance->authCode;
            if (! $code || $code->id !== $authCodeId || $code->user_id !== $userIdentifier || $code->revoked
                || ! is_string($code->scopes) || $values !== json_decode($code->scopes, true, 32)) {
                throw new McpOAuthException('invalid_grant');
            }
            $this->issuance->family = McpRefreshFamily::query()->create([
                'principal_id' => $userIdentifier,
                'expires_at' => min(now()->addSeconds($this->config->seconds('refresh_absolute_seconds')), $state->consent->expires_at),
                'last_used_at' => now(),
            ]);
        } else {
            $oldRefresh = $this->issuance->refreshToken;
            $oldAccess = $oldRefresh ? McpAccessToken::query()->find($oldRefresh->access_token_id) : null;
            if (! $oldAccess || $oldAccess->user_id !== $userIdentifier
                || $this->issuance->family?->principal_id !== $userIdentifier
                || array_diff($values, $oldAccess->scopes)) {
                throw new McpOAuthException('invalid_grant');
            }
            if (array_diff($oldAccess->scopes, $values) !== []) {
                $this->issuance->family->increment('authority_revision');
                McpExecutionGrant::where('family_id', $this->issuance->family->id)->whereNull('revoked_at')
                    ->update(['revoked_at' => now(), 'revocation_reason' => 'scope_reduced']);
            }
        }

        return $scopes;
    }
}
