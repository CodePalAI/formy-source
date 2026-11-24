<?php

namespace App\Http\Controllers\CashCow;

use App\Http\Controllers\Controller;
use App\Models\CashCow\CashCowPlacement;
use App\Models\Forms\Form;
use App\Service\CashCow\CashCowPlacementRules;
use App\Service\CashCow\CashCowPreviewTokens;
use App\Service\CashCow\CashCowStorefrontConfig;
use App\Service\Audit\AuditLogger;
use App\Models\AdminAuditLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Which Formy forms the store shows, where, and how.
 *
 * Every change drops the storefront config cache, so a saved placement reaches
 * the store within the loader's own one-minute HTTP cache.
 */
class CashCowAppPlacementController extends Controller
{
    use ResolvesLinkedCashCowStore;

    private const MAX_PLACEMENTS = 20;

    public function index(Request $request): JsonResponse
    {
        $store = $this->linkedStore($request);

        $placements = CashCowPlacement::query()
            ->where('cashcow_store_id', $store->id)
            ->with('form')
            ->orderBy('position')
            ->orderBy('id')
            ->get();

        return response()->json([
            'placements' => $placements->map(fn (CashCowPlacement $placement) => $this->present($placement, (int) $store->workspace_id))->values(),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $store = $this->linkedStore($request);
        $form = $this->usableForm($request, (int) $store->workspace_id);
        $rules = CashCowPlacementRules::normalize($request->all());

        abort_if(
            CashCowPlacement::query()->where('cashcow_store_id', $store->id)->count() >= self::MAX_PLACEMENTS,
            422,
            trans('messages.cashcow.placements.too_many'),
        );

        $placement = DB::transaction(fn () => CashCowPlacement::create([
            'cashcow_store_id' => $store->id,
            'form_id' => $form->id,
            'status' => $request->input('status') === CashCowPlacement::STATUS_PAUSED
                ? CashCowPlacement::STATUS_PAUSED
                : CashCowPlacement::STATUS_ACTIVE,
            'position' => (int) CashCowPlacement::query()->where('cashcow_store_id', $store->id)->max('position') + 1,
            'created_by' => $store->linked_by,
            ...$rules,
        ]));

        $this->changed($store, 'cashcow.placement.created', $placement);

        return response()->json(['placement' => $this->present($placement->load('form'), (int) $store->workspace_id)], 201);
    }

    public function update(Request $request, int $placement): JsonResponse
    {
        $store = $this->linkedStore($request);
        $found = CashCowPlacement::query()->where('cashcow_store_id', $store->id)->findOrFail($placement);

        if ($request->has('mode')) {
            $form = $this->usableForm($request, (int) $store->workspace_id);
            $found->fill(['form_id' => $form->id, ...CashCowPlacementRules::normalize($request->all())]);
        }

        if (in_array($request->input('status'), [CashCowPlacement::STATUS_ACTIVE, CashCowPlacement::STATUS_PAUSED], true)) {
            $found->status = $request->input('status');
        }

        $found->save();

        $this->changed($store, 'cashcow.placement.updated', $found);

        return response()->json(['placement' => $this->present($found->load('form'), (int) $store->workspace_id)]);
    }

    public function destroy(Request $request, int $placement): JsonResponse
    {
        $store = $this->linkedStore($request);
        $found = CashCowPlacement::query()->where('cashcow_store_id', $store->id)->findOrFail($placement);
        $found->delete();

        $this->changed($store, 'cashcow.placement.deleted', $found);

        return response()->json(['deleted' => true]);
    }

    /** A link that opens the live store with the merchant's placements visible, paused ones too. */
    public function preview(Request $request): JsonResponse
    {
        $store = $this->linkedStore($request);
        $base = $store->primaryUrl();

        if ($base === null) {
            return response()->json([
                'message' => trans('messages.cashcow.placements.no_store_url'),
                'code' => 'cashcow.no_store_url',
            ], 422);
        }

        $token = CashCowPreviewTokens::fromConfig()->mint($store);

        return response()->json([
            'url' => rtrim($base, '/').'/?formy_preview='.rawurlencode($token['token']),
            'expires_at' => $token['expires_at'],
        ]);
    }

    private function usableForm(Request $request, int $workspaceId): Form
    {
        $request->validate(['form_id' => ['required', 'integer']]);

        $form = Form::query()->where('workspace_id', $workspaceId)->find((int) $request->input('form_id'));

        abort_if($form === null, 422, trans('messages.cashcow.placements.form_missing'));
        abort_unless(CashCowStorefrontConfig::usable($form, $workspaceId), 422, trans('messages.cashcow.placements.form_not_public'));

        return $form;
    }

    /** @return array<string,mixed> */
    private function present(CashCowPlacement $placement, int $workspaceId): array
    {
        $form = $placement->form;

        return [
            'id' => $placement->id,
            'mode' => $placement->mode,
            'status' => $placement->status,
            'position' => $placement->position,
            'pages' => $placement->pages,
            'appearance' => $placement->appearance,
            'trigger' => $placement->trigger,
            'frequency' => $placement->frequency,
            'prefill' => $placement->prefill,
            'form' => $form === null ? null : [
                'id' => $form->id,
                'title' => $form->title,
                'slug' => $form->slug,
                'url' => $form->share_url,
                'visibility' => $form->visibility,
                'is_closed' => (bool) $form->is_closed,
            ],
            // Paused by circumstance rather than by choice: the form was
            // unpublished, closed, deleted or moved since this was saved.
            'live' => $placement->status === CashCowPlacement::STATUS_ACTIVE
                && CashCowStorefrontConfig::usable($form, $workspaceId),
        ];
    }

    private function changed($store, string $action, CashCowPlacement $placement): void
    {
        CashCowStorefrontConfig::forget((int) $store->cashcow_store_id);

        AuditLogger::record($action, [
            'actor' => null,
            'category' => AdminAuditLog::CATEGORY_INTEGRATION,
            'target' => $placement,
            'workspace_id' => $store->workspace_id,
            'summary' => sprintf('CashCow store %d placement %d', (int) $store->cashcow_store_id, $placement->id),
            'meta' => ['cashcow_store_id' => (int) $store->cashcow_store_id, 'mode' => $placement->mode, 'form_id' => $placement->form_id],
        ]);
    }
}
