<?php

namespace App\Service\CashCow;

use App\Models\CashCow\CashCowStore;

/**
 * Whether the CashCow integration may act, and for which stores.
 *
 * Two install-wide signals, both failing closed:
 *
 *  1. `cashcow.enabled` — the kill switch, off by default.
 *  2. `cashcow.store_allowlist` — optional; while CashCow reviews the app it
 *     names the stores that may use it.
 *
 * Plan entitlements are separate and per feature: connecting and showing forms
 * on a store are on every plan; after-purchase sends need Bulk Send (Lite and
 * up) and are checked where they happen.
 *
 * Reading history and disconnecting never go through this gate, so turning
 * the switch off can never strand a merchant without a way out.
 */
final class CashCowAvailability
{
    public static function enabled(): bool
    {
        return (bool) config('cashcow.enabled', false)
            && (string) config('cashcow.app_token', '') !== '';
    }

    public static function storeAllowed(int $cashcowStoreId): bool
    {
        $allowlist = array_map('intval', (array) config('cashcow.store_allowlist', []));

        return $allowlist === [] || in_array($cashcowStoreId, $allowlist, true);
    }

    public static function availableFor(CashCowStore $store): bool
    {
        return self::enabled() && self::storeAllowed((int) $store->cashcow_store_id);
    }
}
