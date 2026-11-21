<?php

namespace App\Service\Mcp\Auth;

use App\Events\Mcp\McpConnectionRevoked;
use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpAuthCode;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Models\Mcp\McpRefreshFamily;
use App\Models\Mcp\McpRefreshToken;
use App\Service\Auth\UserAuthorizationLock;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;

final class McpRevocationService
{
    public function __construct(private UserAuthorizationLock $actors)
    {
    }

    public function connection(string $id, string $reason = 'disconnected'): void
    {
        DB::transaction(function () use ($id, $reason) {
            $snapshot = McpConnection::find($id);
            $connection = $snapshot === null ? null : $this->lockConnection($id, $snapshot->user_id);
            if (! $connection) {
                return;
            }
            $this->supersede($connection);
            $connection->forceFill(['revoked_at' => now(), 'revocation_reason' => $reason])->save();
            McpAudit::connection('connection_revoked', $connection);
            event(new McpConnectionRevoked($connection->id, $connection->user_id, $reason));
        });
    }

    /** Caller holds User then Connection; superseding consent invalidates all old credentials. */
    public function supersede(McpConnection $connection): void
    {
        $principalIds = McpOAuthPrincipal::query()->where('connection_id', $connection->id)->pluck('id');
        McpOAuthPrincipal::query()->whereIn('id', $principalIds)->update(['revoked_at' => now()]);
        McpAuthCode::query()->whereIn('user_id', $principalIds)->update(['revoked' => true]);
        $familyIds = McpRefreshFamily::query()->whereIn('principal_id', $principalIds)->pluck('id');
        McpRefreshFamily::query()->whereIn('id', $familyIds)
            ->update(['revoked_at' => now(), 'revocation_reason' => 'consent_changed']);
        McpAccessToken::query()->whereIn('family_id', $familyIds)->update(['revoked' => true]);
        McpRefreshToken::query()->whereIn('family_id', $familyIds)->update(['revoked' => true]);
        McpExecutionGrant::where('connection_id', $connection->id)->whereNull('revoked_at')
            ->update(['revoked_at' => now(), 'revocation_reason' => 'consent_changed']);
    }

    public function family(string $id, string $reason): void
    {
        DB::transaction(function () use ($id, $reason) {
            $family = McpRefreshFamily::query()->find($id);
            $principal = $family ? McpOAuthPrincipal::query()->find($family->principal_id) : null;
            if (! $principal) {
                return;
            }
            $connection = $this->lockConnection($principal->connection_id, $principal->user_id);
            if (! $connection) {
                return;
            }
            McpRefreshFamily::query()->whereKey($id)->update(['revoked_at' => now(), 'revocation_reason' => $reason]);
            McpAccessToken::query()->where('family_id', $id)->update(['revoked' => true]);
            McpRefreshToken::query()->where('family_id', $id)->update(['revoked' => true]);
            McpExecutionGrant::where('family_id', $id)->whereNull('revoked_at')
                ->update(['revoked_at' => now(), 'revocation_reason' => $reason]);
            McpAudit::connection('refresh_family_revoked', $connection, $id);
        });
    }

    /** Trusted lifecycle API: revoke this access credential and its grants, not the family or refresh credential. */
    public function accessToken(string $id): void
    {
        DB::transaction(function () use ($id): void {
            $token = McpAccessToken::find($id);
            $grant = $token === null ? McpExecutionGrant::where('source_token_id', $id)->first() : null;
            $principalId = $token?->user_id ?? $grant?->principal_id;
            $principal = $principalId === null ? null : McpOAuthPrincipal::find($principalId);
            if ($principal === null) {
                return;
            }
            $connection = $this->lockConnection($principal->connection_id, $principal->user_id);
            if ($connection === null) {
                return;
            }
            McpAccessToken::whereKey($id)->update(['revoked' => true, 'explicit_revoked_at' => now()]);
            McpExecutionGrant::where('source_token_id', $id)->where('connection_id', $connection->id)->whereNull('revoked_at')
                ->update(['revoked_at' => now(), 'revocation_reason' => 'access_revoked']);
            McpAudit::connection('access_token_revoked', $connection, $token?->family_id ?? $grant?->family_id);
        });
    }

    private function lockConnection(string $id, int $userId): ?McpConnection
    {
        try {
            $this->actors->acquire($userId);
        } catch (ModelNotFoundException) {
            return null;
        }

        return McpConnection::whereKey($id)->where('user_id', $userId)->lockForUpdate()->first();
    }
}
