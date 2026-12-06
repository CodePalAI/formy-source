<?php

namespace App\Http\Controllers\Studio;

use App\Http\Controllers\Controller;
use App\Http\Middleware\EnsureDocumentStudioAccess;
use App\Models\Workspace;
use App\Service\Studio\StudioAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Whether the caller may open the studio in this workspace — the answer the
 * client shows or hides the menu entry by. It is the same check the
 * `studio.access` middleware makes, so the two cannot disagree.
 */
class StudioAccessController extends Controller
{
    public function show(Request $request, Workspace $workspace, StudioAccess $access): JsonResponse
    {
        $user = EnsureDocumentStudioAccess::user($request);
        abort_if($user === null, 401);
        abort_unless($user->ownsWorkspace($workspace), 403, trans('studio.not_member'));

        $enabled = $access->userCanUse($user, $workspace);
        if ($enabled && $access->pausedFor($user)) {
            // The power switch is `off`: the client shows that Studio is paused.
            return response()->json(['enabled' => false, 'can_write' => false, 'reason' => 'paused']);
        }

        $afterTerm = $enabled && $access->readOnlyAfterTerm($user, $workspace);

        return response()->json([
            'enabled' => $enabled,
            'can_write' => $enabled && ! $afterTerm && ! $workspace->isReadonlyUser($user),
        ] + ($afterTerm ? [
            // The contract ended: the library can still be downloaded and exported.
            'read_only_reason' => 'contract_ended',
        ] : []));
    }
}
