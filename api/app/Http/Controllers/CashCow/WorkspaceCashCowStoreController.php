<?php

namespace App\Http\Controllers\CashCow;

use App\Http\Controllers\Controller;
use App\Models\CashCow\CashCowStore;
use App\Models\Workspace;
use App\Service\CashCow\CashCowAvailability;
use App\Service\CashCow\CashCowLinker;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The CashCow stores connected to a workspace, as its admins see them in
 * Formy's workspace settings.
 *
 * Listing and disconnecting are outside the kill switch and plan gates on
 * purpose: they are how a workspace takes a store back out, and that must
 * always work.
 */
class WorkspaceCashCowStoreController extends Controller
{
    public function index(Request $request, Workspace $workspace): JsonResponse
    {
        abort_unless($workspace->isAdminUser($request->user()), 403);

        $stores = CashCowStore::query()
            ->linkedTo($workspace->id)
            ->with('linker')
            ->orderByDesc('linked_at')
            ->get();

        return response()->json([
            'available' => CashCowAvailability::enabled(),
            'stores' => $stores->map(fn (CashCowStore $store) => [
                'id' => $store->id,
                'cashcow_store_id' => (int) $store->cashcow_store_id,
                'name' => $store->name,
                'url' => $store->primaryUrl(),
                'status' => $store->status,
                'linked_at' => $store->linked_at?->toIso8601String(),
                'linked_by' => $store->linker?->name,
                'last_launch_at' => $store->last_launch_at?->toIso8601String(),
            ])->values(),
        ]);
    }

    public function destroy(Request $request, Workspace $workspace, int $store): JsonResponse
    {
        abort_unless($workspace->isAdminUser($request->user()), 403);

        $found = CashCowStore::query()->linkedTo($workspace->id)->findOrFail($store);

        CashCowLinker::make()->disconnect($found, $request->user(), 'formy_settings');

        return response()->json(['disconnected' => true]);
    }
}
