<?php

namespace App\Http\Controllers\CashCow;

use App\Http\Controllers\Controller;
use App\Models\CashCow\CashCowLinkRequest;
use App\Models\Workspace;
use App\Service\CashCow\CashCowLinkException;
use App\Service\CashCow\CashCowLinker;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The popup's side of linking, on formy.co.il.
 *
 * `show` is public: before anyone signs in, the popup needs the store's name
 * and its owner's details to say what is being connected and to prefill sign
 * up. The state in the URL is the credential — 48 random characters, single
 * use, minutes long — and the answer carries nothing the store's own admin
 * screen does not already show.
 *
 * `approve` needs a signed-in workspace admin.
 */
class CashCowLinkApprovalController extends Controller
{
    public function show(string $state): JsonResponse
    {
        $request = CashCowLinker::make()->findByState($state);

        if ($request === null || $request->store === null) {
            return self::refused(new CashCowLinkException(CashCowLinkException::NOT_FOUND));
        }

        $store = $request->store;

        return response()->json([
            'link_request' => [
                'status' => $request->effectiveStatus(),
                'expires_at' => $request->expires_at->toIso8601String(),
            ],
            'store' => [
                'name' => $store->name,
                'url' => $store->primaryUrl(),
                'owner_name' => $store->owner_name,
                'owner_email' => $store->owner_email,
                'linked' => $store->isLinked(),
            ],
        ]);
    }

    public function approve(Request $request, string $state): JsonResponse
    {
        $validated = $request->validate([
            'workspace_id' => ['required', 'integer'],
        ]);

        $user = $request->user();
        $workspace = $user->workspaces()->whereKey($validated['workspace_id'])->first();

        if (! $workspace instanceof Workspace) {
            return self::refused(new CashCowLinkException(CashCowLinkException::NOT_ADMIN));
        }

        try {
            $store = CashCowLinker::make()->approve($state, $user, $workspace);
        } catch (CashCowLinkException $exception) {
            return self::refused($exception);
        }

        return response()->json([
            'store' => ['name' => $store->name, 'url' => $store->primaryUrl()],
            'workspace' => ['id' => $workspace->id, 'name' => $workspace->name],
        ]);
    }

    private static function refused(CashCowLinkException $exception): JsonResponse
    {
        return response()->json([
            'message' => trans('messages.cashcow.errors.link.'.$exception->reason),
            'code' => 'cashcow.link.'.$exception->reason,
        ], $exception->status());
    }
}
