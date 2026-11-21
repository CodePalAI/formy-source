<?php

namespace App\Service\CashCow;

use App\Models\CashCow\CashCowPlacement;
use App\Models\CashCow\CashCowStore;
use App\Models\Forms\Form;
use Illuminate\Support\Facades\Cache;

/**
 * What the storefront loader needs to render a store's Formy placements.
 *
 * Public by nature — it is fetched by every visitor of the store — so it holds
 * only what the storefront shows anyway: public form addresses and titles, and
 * the merchant's display choices. A store that is unknown, unlinked, outside
 * the allowlist, or on an install with the switch off gets an empty list, and
 * the loader quietly renders nothing.
 */
final class CashCowStorefrontConfig
{
    public const VERSION = 1;

    private const CACHE_SECONDS = 60;

    /** @return array<string,mixed> */
    public static function for(int $cashcowStoreId, bool $preview = false): array
    {
        if (! CashCowAvailability::enabled() || ! CashCowAvailability::storeAllowed($cashcowStoreId)) {
            return self::empty($cashcowStoreId);
        }

        if ($preview) {
            return self::build($cashcowStoreId, true);
        }

        return Cache::remember(self::cacheKey($cashcowStoreId), self::CACHE_SECONDS, fn () => self::build($cashcowStoreId, false));
    }

    public static function forget(int $cashcowStoreId): void
    {
        Cache::forget(self::cacheKey($cashcowStoreId));
    }

    /** @return array<string,mixed> */
    private static function build(int $cashcowStoreId, bool $preview): array
    {
        $store = CashCowStore::query()->where('cashcow_store_id', $cashcowStoreId)->first();

        if ($store === null || ! $store->isLinked()) {
            return self::empty($cashcowStoreId);
        }

        $placements = CashCowPlacement::query()
            ->where('cashcow_store_id', $store->id)
            ->when(! $preview, fn ($query) => $query->where('status', CashCowPlacement::STATUS_ACTIVE))
            ->with('form')
            ->orderBy('position')
            ->orderBy('id')
            ->get()
            ->filter(fn (CashCowPlacement $placement) => self::usable($placement->form, (int) $store->workspace_id))
            ->map(fn (CashCowPlacement $placement) => [
                'id' => $placement->id,
                'mode' => $placement->mode,
                'paused' => $placement->status !== CashCowPlacement::STATUS_ACTIVE,
                'form' => [
                    'slug' => $placement->form->slug,
                    'title' => $placement->form->title,
                ],
                'url' => $placement->form->share_url,
                'pages' => $placement->pages,
                'appearance' => $placement->appearance,
                'trigger' => $placement->trigger,
                'frequency' => $placement->frequency,
                'prefill' => $placement->prefill,
            ])
            ->values()
            ->all();

        return [
            'v' => self::VERSION,
            'store' => $cashcowStoreId,
            'preview' => $preview,
            'placements' => $placements,
        ];
    }

    /** A form a stranger can open: public, open, and still in the store's workspace. */
    public static function usable(?Form $form, int $workspaceId): bool
    {
        return $form !== null
            && ! $form->trashed()
            && (int) $form->workspace_id === $workspaceId
            && $form->visibility === 'public'
            && ! $form->is_closed;
    }

    /** @return array<string,mixed> */
    private static function empty(int $cashcowStoreId): array
    {
        return ['v' => self::VERSION, 'store' => $cashcowStoreId, 'preview' => false, 'placements' => []];
    }

    private static function cacheKey(int $cashcowStoreId): string
    {
        return 'cashcow:storefront:v'.self::VERSION.':'.$cashcowStoreId;
    }
}
