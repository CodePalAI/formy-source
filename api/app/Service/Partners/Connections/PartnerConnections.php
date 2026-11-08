<?php

namespace App\Service\Partners\Connections;

use App\Models\Partners\PartnerConnection;
use App\Models\Partners\PartnerEvent;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;

/**
 * Writes the partner connection record and its funnel.
 *
 * Every funnel step is a first-time stamp: `whereNull` keeps the first value,
 * so a retry, a second component or a reinstall never moves it. Nothing here
 * touches a user's first-touch acquisition columns.
 */
final class PartnerConnections
{
    /** How often `last_seen_at` is refreshed; a side panel loads on every page. */
    private const SEEN_RESOLUTION_SECONDS = 600;

    public static function make(): self
    {
        return new self();
    }

    public function find(string $partner, string $externalOrgId): ?PartnerConnection
    {
        return PartnerConnection::query()
            ->where('partner', $partner)
            ->where('external_org_id', PartnerConnection::normalizeOrgId($externalOrgId))
            ->first();
    }

    /** The organization was seen (first open, or any later visit). */
    public function seen(string $partner, string $externalOrgId): PartnerConnection
    {
        $orgId = PartnerConnection::normalizeOrgId($externalOrgId);
        $now = now();

        $connection = PartnerConnection::query()->firstOrCreate(
            ['partner' => $partner, 'external_org_id' => $orgId],
            [
                'status' => PartnerConnection::STATUS_PROVISIONAL,
                'first_seen_at' => $now,
                'last_seen_at' => $now,
                'session_version' => 1,
                'test_completions' => 0,
            ],
        );

        if (! $connection->wasRecentlyCreated
            && ($connection->last_seen_at === null
                || $connection->last_seen_at->diffInSeconds($now) >= self::SEEN_RESOLUTION_SECONDS)) {
            PartnerConnection::query()->whereKey($connection->id)->update(['last_seen_at' => $now]);
            $connection->last_seen_at = $now;
        }

        return $connection;
    }

    /**
     * A verified person linked the organization to a workspace.
     *
     * The workspace is set once: moving a connected organization to another
     * workspace is a staff action, not something a component can do.
     */
    public function verify(
        PartnerConnection $connection,
        Workspace $workspace,
        User $owner,
        ?string $installerExternalId,
        ?string $installerName,
    ): PartnerConnection {
        return DB::transaction(function () use ($connection, $workspace, $owner, $installerExternalId, $installerName) {
            /** @var PartnerConnection $locked */
            $locked = PartnerConnection::query()->lockForUpdate()->findOrFail($connection->id);

            $locked->forceFill([
                'workspace_id' => $locked->workspace_id ?? $workspace->id,
                'owner_user_id' => $locked->owner_user_id ?? $owner->id,
                'installed_by_external_user_id' => $locked->installed_by_external_user_id ?? $installerExternalId,
                'installed_by_name' => $locked->installed_by_name ?? $installerName,
                'status' => $locked->status === PartnerConnection::STATUS_TOKEN_CONNECTED
                    ? PartnerConnection::STATUS_TOKEN_CONNECTED
                    : PartnerConnection::STATUS_VERIFIED,
                'verified_at' => $locked->verified_at ?? now(),
                'first_seen_at' => $locked->first_seen_at ?? now(),
                'disconnected_at' => null,
            ])->save();

            return $locked;
        });
    }

    public function tokenConnected(PartnerConnection $connection): void
    {
        PartnerConnection::query()->whereKey($connection->id)->update([
            'status' => PartnerConnection::STATUS_TOKEN_CONNECTED,
            'last_error_at' => null,
            'last_error_code' => null,
        ]);
        $this->markFirst($connection, 'token_connected_at');
    }

    public function tokenDisconnected(PartnerConnection $connection): void
    {
        PartnerConnection::query()->whereKey($connection->id)
            ->where('status', PartnerConnection::STATUS_TOKEN_CONNECTED)
            ->update(['status' => PartnerConnection::STATUS_VERIFIED]);
    }

    public function disconnected(PartnerConnection $connection): void
    {
        PartnerConnection::query()->whereKey($connection->id)->update([
            'status' => PartnerConnection::STATUS_DISCONNECTED,
            'disconnected_at' => now(),
            'session_version' => DB::raw('session_version + 1'),
        ]);
    }

    /** Stamp a funnel column the first time only. Returns whether this call stamped it. */
    public function markFirst(PartnerConnection $connection, string $column): bool
    {
        if (! in_array($column, PartnerConnection::FUNNEL, true) && $column !== 'first_real_send_at') {
            throw new \InvalidArgumentException("Unknown funnel column {$column}.");
        }

        $stamped = PartnerConnection::query()->whereKey($connection->id)->whereNull($column)
            ->update([$column => now()]) > 0;

        if ($stamped) {
            $connection->setAttribute($column, now());
        }

        return $stamped;
    }

    public function recordError(PartnerConnection $connection, string $code): void
    {
        PartnerConnection::query()->whereKey($connection->id)->update([
            'last_error_at' => now(),
            'last_error_code' => mb_substr($code, 0, 64),
        ]);
    }

    public function recordSync(PartnerConnection $connection): void
    {
        PartnerConnection::query()->whereKey($connection->id)->update(['last_sync_at' => now()]);
    }

    public function event(
        string $partner,
        ?PartnerConnection $connection,
        ?string $externalOrgId,
        string $event,
        ?string $component = null,
        ?int $valueMs = null,
    ): void {
        if (! in_array($event, PartnerEvent::EVENTS, true)) {
            return;
        }

        PartnerEvent::query()->create([
            'partner_connection_id' => $connection?->id,
            'partner' => $partner,
            'external_org_id' => $externalOrgId !== null ? PartnerConnection::normalizeOrgId($externalOrgId) : $connection?->external_org_id,
            'event' => $event,
            'component' => $component,
            'value_ms' => $valueMs !== null ? max(0, min($valueMs, 600000)) : null,
            'created_at' => now(),
        ]);
    }
}
