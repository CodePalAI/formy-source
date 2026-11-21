<?php

namespace App\Service\Partners\Connections;

use App\Models\CashCow\CashCowStore;
use App\Models\Morning\MorningConnection;
use App\Models\Partners\PartnerConnection;
use App\Models\User;
use Illuminate\Support\Carbon;

/**
 * Keeps CashCow stores and Morning connections visible as partner
 * connections, so /admin shows every account that arrived through or
 * connected a partner in one place. CashCow and Morning keep their own
 * tables; this mirrors only who, which workspace, and how far.
 */
final class PartnerConnectionSync
{
    public static function cashcow(CashCowStore $store): void
    {
        $linked = $store->workspace_id !== null && $store->status !== CashCowStore::STATUS_DISCONNECTED;

        self::upsert(PartnerConnection::PARTNER_CASHCOW, (string) $store->cashcow_store_id, [
            'external_org_name' => $store->name,
            'workspace_id' => $linked ? $store->workspace_id : null,
            'owner_user_id' => $linked ? $store->linked_by : null,
            'installed_by_name' => $store->owner_name,
            'status' => match (true) {
                $store->status === CashCowStore::STATUS_DISCONNECTED => PartnerConnection::STATUS_DISCONNECTED,
                $linked => PartnerConnection::STATUS_VERIFIED,
                default => PartnerConnection::STATUS_PROVISIONAL,
            },
            'first_seen_at' => $store->created_at,
            'verified_at' => $store->linked_at,
            'disconnected_at' => $store->disconnected_at,
            'last_seen_at' => $store->last_launch_at,
        ]);
    }

    public static function morning(MorningConnection $connection): void
    {
        $business = (array) ($connection->business ?? []);
        $externalId = isset($business['id']) && is_scalar($business['id']) ? (string) $business['id'] : 'connection-' . $connection->id;
        $owner = $connection->workspace?->owners()->orderBy('users.id')->first();

        self::upsert(PartnerConnection::PARTNER_MORNING, $externalId, [
            'external_org_name' => isset($business['name']) && is_string($business['name']) ? $business['name'] : $connection->name,
            'workspace_id' => $connection->trashed() ? null : $connection->workspace_id,
            'owner_user_id' => $owner instanceof User ? $owner->id : null,
            'status' => match (true) {
                $connection->trashed() || $connection->status === MorningConnection::STATUS_REVOKED => PartnerConnection::STATUS_DISCONNECTED,
                $connection->status === MorningConnection::STATUS_VERIFIED => PartnerConnection::STATUS_VERIFIED,
                default => PartnerConnection::STATUS_PROVISIONAL,
            },
            'first_seen_at' => $connection->created_at,
            'verified_at' => $connection->last_verified_at,
            'disconnected_at' => $connection->deleted_at,
            'last_error_at' => $connection->last_error_at,
            'last_error_code' => $connection->last_error_code !== null ? mb_substr((string) $connection->last_error_code, 0, 64) : null,
        ]);
    }

    private static function upsert(string $partner, string $externalId, array $values): void
    {
        $row = PartnerConnection::query()->firstOrNew([
            'partner' => $partner,
            'external_org_id' => PartnerConnection::normalizeOrgId($externalId),
        ]);

        // First-time stamps keep their first value.
        foreach (['first_seen_at', 'verified_at'] as $first) {
            if ($row->{$first} !== null) {
                unset($values[$first]);
            }
        }

        $row->forceFill(array_merge(['session_version' => $row->session_version ?? 1, 'test_completions' => $row->test_completions ?? 0], $values));
        $row->first_seen_at ??= Carbon::now();
        $row->save();
    }
}
