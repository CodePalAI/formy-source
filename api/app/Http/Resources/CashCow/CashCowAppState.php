<?php

namespace App\Http\Resources\CashCow;

use App\Models\CashCow\CashCowLinkRequest;
use App\Models\CashCow\CashCowOrderDispatch;
use App\Models\CashCow\CashCowStore;
use App\Service\CashCow\CashCowAvailability;
use App\Service\Plans\PlanPolicy;

/**
 * Everything the settings page needs to decide what to show, in one payload.
 *
 * Never carries the account token, the store owner's account id or anything
 * from the linked workspace beyond its name and plan: whoever can open the app
 * inside the store sees this.
 */
final class CashCowAppState
{
    /** @return array<string,mixed> */
    public static function build(CashCowStore $store): array
    {
        $store->loadMissing(['workspace', 'linker']);

        return [
            'available' => CashCowAvailability::availableFor($store),
            'store' => [
                'id' => $store->id,
                'cashcow_store_id' => (int) $store->cashcow_store_id,
                'name' => $store->name,
                'owner_name' => $store->owner_name,
                'owner_email' => $store->owner_email,
                'url' => $store->primaryUrl(),
                'urls' => array_values((array) $store->store_urls),
                'status' => $store->status,
                'has_api_access' => $store->account_token !== null && $store->status !== CashCowStore::STATUS_ACCESS_LOST,
            ],
            'connection' => self::connection($store),
            'pending_link' => self::pendingLink($store),
        ];
    }

    /** @return array<string,mixed>|null */
    private static function connection(CashCowStore $store): ?array
    {
        if (! $store->isLinked() || $store->workspace === null) {
            return null;
        }

        $workspace = $store->workspace;

        return [
            'workspace' => [
                'id' => $workspace->id,
                'name' => $workspace->name,
            ],
            'linked_at' => $store->linked_at?->toIso8601String(),
            'linked_by' => $store->linker?->name,
            'plan' => [
                'tier' => PlanPolicy::tierForWorkspace($workspace),
                'after_purchase' => PlanPolicy::workspaceHasFeature($workspace, 'bulk_send'),
                'remove_branding' => PlanPolicy::workspaceHasFeature($workspace, 'remove_branding'),
                'phone_delivery' => PlanPolicy::workspaceHasFeature($workspace, 'phone_delivery'),
            ],
            // Orders whose form did not go out, for the activity tab's badge.
            'attention' => CashCowOrderDispatch::query()
                ->whereHas('order', fn ($order) => $order->where('cashcow_store_id', $store->id))
                ->where('status', CashCowOrderDispatch::STATUS_FAILED)
                ->count(),
        ];
    }

    /** @return array<string,mixed>|null */
    private static function pendingLink(CashCowStore $store): ?array
    {
        $request = CashCowLinkRequest::query()
            ->where('cashcow_store_id', $store->id)
            ->where('status', CashCowLinkRequest::STATUS_PENDING)
            ->where('expires_at', '>', now())
            ->latest('id')
            ->first();

        return $request === null ? null : [
            'id' => $request->id,
            'expires_at' => $request->expires_at->toIso8601String(),
        ];
    }
}
