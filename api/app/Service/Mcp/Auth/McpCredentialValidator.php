<?php

namespace App\Service\Mcp\Auth;

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpRefreshFamily;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Plans\NativeEntitlementRoots;
use Closure;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;
use Psr\Http\Message\ServerRequestInterface;

final class McpCredentialValidator
{
    public function __construct(
        private McpPrincipalValidator $principals,
        private McpClientRepository $clients,
        private McpOAuthConfig $config,
        private UserAuthorizationLock $actors,
    ) {
    }

    public function validatedRequest(ServerRequestInterface $request): McpCredentialContext
    {
        $tokenId = $request->getAttribute('oauth_access_token_id');
        $principalId = $request->getAttribute('oauth_user_id');
        $clientId = $request->getAttribute('oauth_client_id');
        $scopes = $request->getAttribute('oauth_scopes');
        if (! is_string($tokenId) || ! is_string($principalId) || ! is_string($clientId)
            || ! is_array($scopes) || ! array_is_list($scopes)) {
            throw new McpOAuthException('invalid_token', 401);
        }

        return $this->validateRecords($tokenId, $principalId, $clientId, $scopes);
    }

    private function validateRecords(string $tokenId, string $principalId, string $clientId, array $scopes): McpCredentialContext
    {
        if (! config('mcp.formy.oauth.enabled')) {
            throw new McpOAuthException('invalid_token', 401);
        }
        $token = McpAccessToken::query()->find($tokenId);
        $family = $token ? McpRefreshFamily::query()->find($token->family_id) : null;
        if (! $token || ! $family || $token->revoked || $token->expires_at->lte(now())
            || $token->user_id !== $principalId || $token->client_id !== $clientId
            || $family->principal_id !== $principalId || $family->revoked_at !== null
            || $family->expires_at->lte(now())
            || $family->last_used_at->addSeconds($this->config->seconds('refresh_idle_seconds'))->lte(now())
            || $scopes !== $token->scopes) {
            throw new McpOAuthException('invalid_token', 401);
        }
        // One pass reads the policy state, the client, its metadata and its
        // identity once each; every check below still runs on those reads.
        $reads = new McpCredentialReads();
        try {
            $state = $this->principals->validate($principalId, $clientId, $reads);
        } catch (McpOAuthException $exception) {
            if (! in_array($exception->error, ['invalid_grant', 'invalid_scope'], true)) {
                throw $exception;
            }

            throw new McpOAuthException('invalid_token', 401);
        }
        $client = $this->clients->findActive($clientId, $reads);
        if (! $client || ! in_array('mcp:use', $scopes, true)
            || array_diff($scopes, $state->grants->scopes()) || array_diff($scopes, $client->scopes)) {
            throw new McpOAuthException('invalid_token', 401);
        }

        return new McpCredentialContext($state, $tokenId, $family->id, $scopes);
    }

    /** Revalidate saved context before an operation; it is not durable job authority. */
    public function revalidate(McpCredentialContext $context): McpCredentialContext
    {
        return $this->fromReference(McpCredentialReference::fromContext($context));
    }

    public function fromReference(McpCredentialReference $reference): McpCredentialContext
    {
        $ids = $reference->identifiers;
        if (! is_string($ids['resource'] ?? null) || ! is_string($ids['principal_id'] ?? null)
            || ! is_string($ids['client_id'] ?? null)) {
            throw new McpOAuthException('invalid_token', 401);
        }
        $current = $this->validateRecords($reference->tokenId, $ids['principal_id'], $ids['client_id'], $reference->tokenScopes);
        if ($current->identifiers() !== $ids || $current->familyId !== $reference->familyId
            || ! hash_equals($current->authorityFingerprint(), $reference->authorityFingerprint)) {
            throw new McpOAuthException('invalid_token', 401);
        }

        return $current;
    }

    /** Locks credential lifecycle only; callback MUST independently authorize its domain operation and approval. */
    public function withLocked(McpCredentialContext $credential, Closure $callback): mixed
    {
        $scope = app(NativeEntitlementRoots::class)->current();
        if ($scope !== null) {
            if ($scope->lifecycleBinding() !== McpEntitlementLifecycleLocks::identity($credential)) {
                throw new OperationException(OperationFailure::InvalidState);
            }
            $scope->assertUser($credential->actor()->id);

            return $callback($this->revalidate($credential));
        }

        return DB::transaction(function () use ($credential, $callback) {
            $ids = $credential->identifiers();
            try {
                $this->actors->acquire($ids['user_id']);
            } catch (ModelNotFoundException) {
                throw new McpOAuthException('invalid_token', 401);
            }
            $connection = McpConnection::query()->whereKey($ids['connection_id'])->lockForUpdate()->first();
            if (! $connection || $this->clients->lockActive($ids['client_id']) === null) {
                throw new McpOAuthException('invalid_token', 401);
            }

            return $callback($this->revalidate($credential));
        });
    }
}
