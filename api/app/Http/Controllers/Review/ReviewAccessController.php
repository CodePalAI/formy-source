<?php

namespace App\Http\Controllers\Review;

use App\Http\Controllers\Controller;
use App\Http\Middleware\EnsureDocumentStudioAccess;
use App\Models\Workspace;
use App\Service\Review\ReviewAccess;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Whether the caller may open "עין שנייה" in this workspace — what the client
 * shows or hides the menu entry by. The same check the `review.access`
 * middleware makes, so the two cannot disagree. `paused`: Studio's power
 * switch is `off`, so new checks wait while everything else stays open.
 */
class ReviewAccessController extends Controller
{
    public function show(Request $request, Workspace $workspace, ReviewAccess $access): JsonResponse
    {
        $user = EnsureDocumentStudioAccess::user($request);
        abort_if($user === null, 401);
        abort_unless($user->ownsWorkspace($workspace), 403, trans('review.not_member'));

        $enabled = $access->userCanUse($user, $workspace);

        return response()->json([
            'enabled' => $enabled,
            'can_write' => $enabled && ! $workspace->isReadonlyUser($user),
            'paused' => $enabled && $access->pausedFor($user),
            'retention_days' => (int) config('review.retention_days', 30),
            'max_pages' => min((int) config('review.limits.max_pages', 12), \App\Service\Studio\Engine\DocsEngineClient::REVIEW_MAX_PAGES),
            'max_files' => (int) config('review.limits.max_files_per_upload', 40),
            'max_file_mb' => (int) config('review.limits.max_file_mb', 25),
        ]);
    }
}
