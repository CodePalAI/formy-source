<?php

namespace App\Service\Mcp\Auth;

use App\Events\Mcp\McpConnectionRevoked;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpConsent;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Models\User;
use App\Service\Auth\UserAuthorizationLock;
use Illuminate\Support\Facades\DB;

final class McpConsentService
{
    public function __construct(
        private McpOAuthConfig $config,
        private McpPrincipalValidator $principals,
        private McpRevocationService $revocation,
        private UserAuthorizationLock $actors,
        private McpClientRepository $clients,
    ) {
    }

    public function issue(
        User $actor,
        string $clientId,
        McpGrantSet $grants,
        ?string $connectionId = null,
        ?int $expectedVersion = null,
    ): McpOAuthPrincipal {
        return DB::transaction(function () use ($actor, $clientId, $grants, $connectionId, $expectedVersion) {
            $actor = $this->actors->acquire($actor->id);
            if ($actor->is_blocked) {
                throw new McpOAuthException('access_denied', 403);
            }
            $grants->assertCurrentMemberships($actor);
            if ($connectionId === null) {
                if (McpConnection::query()->where('user_id', $actor->id)->whereNull('revoked_at')->count()
                    >= $this->config->limit('max_connections_per_user', 100)) {
                    throw new McpOAuthException('request_limit_exceeded', 429);
                }
                $connection = McpConnection::query()->create(['user_id' => $actor->id, 'client_id' => $clientId, 'consent_version' => 0]);
            } else {
                $connection = McpConnection::query()->whereKey($connectionId)
                    ->where('user_id', $actor->id)->where('client_id', $clientId)->lockForUpdate()->first();
                if (! $connection || $connection->revoked_at !== null || $connection->consent_version !== $expectedVersion) {
                    throw new McpOAuthException('consent_conflict', 409);
                }
                $this->revocation->supersede($connection);
                event(new McpConnectionRevoked($connection->id, $actor->id, 'consent_changed'));
            }
            if ($this->clients->lockActive($clientId) === null) {
                throw new McpOAuthException('invalid_client', 401);
            }
            $version = $connection->consent_version + 1;
            $consent = McpConsent::query()->create([
                'connection_id' => $connection->id,
                'version' => $version,
                'policy_version' => McpPrincipalValidator::POLICY_VERSION,
                'authority' => $grants->snapshot(),
                'authority_hash' => $grants->hash(),
                'actor_security_stamp' => $this->principals->actorSecurityStamp($actor),
                'expires_at' => now()->addSeconds($this->config->seconds('consent_seconds')),
            ]);
            $connection->forceFill(['consent_version' => $version])->save();
            $principal = McpOAuthPrincipal::query()->create([
                'user_id' => $actor->id,
                'client_id' => $clientId,
                'connection_id' => $connection->id,
                'consent_id' => $consent->id,
                'resource_url' => $this->config->resource(),
                'issuer' => $this->config->issuer(),
            ]);
            McpAudit::connection('consent_granted', $connection);

            return $principal;
        });
    }

    public function reduce(User $actor, string $connectionId, int $version, array $selection): McpConnection
    {
        return DB::transaction(function () use ($actor, $connectionId, $version, $selection) {
            $actor = $this->actors->acquire($actor->id);
            $connection = McpConnection::query()->whereKey($connectionId)->where('user_id', $actor->id)->lockForUpdate()->firstOrFail();
            $consent = $connection->consents()->where('version', $connection->consent_version)->firstOrFail();
            $previous = McpGrantSet::restore($consent->authority);
            $reduced = McpGrantSet::select($actor, $selection, $previous->scopes());
            if (! $reduced->isSubsetOf($previous)) {
                throw new McpOAuthException('invalid_scope');
            }
            $this->issue($actor, $connection->client_id, $reduced, $connection->id, $version);

            return $connection->fresh();
        });
    }
}
