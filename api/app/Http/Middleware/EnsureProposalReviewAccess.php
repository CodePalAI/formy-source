<?php

namespace App\Http\Middleware;

use App\Service\Review\ReviewAccess;
use Closure;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;

/**
 * The single gate in front of every `/review/{workspace}` route: a member of
 * the workspace, the workspace may use "עין שנייה" (the `review:access`
 * allowlist, or Formy staff), for anything that writes a member allowed to
 * write, and for a new check (a drop, a recheck, a retry) Studio's power
 * switch not `off` (staff pass).
 */
class EnsureProposalReviewAccess
{
    /** The error code of a check refused because Studio's power switch is `off`. */
    public const PAUSED = 'review_paused';

    /**
     * The routes that start a check, and so need the docs engine. A test in
     * ReviewDocumentsTest fails if any other route can queue RunProposalReview.
     */
    public const CHECKS = ['review.documents.store', 'review.documents.recheck', 'review.documents.retry'];

    public function __construct(private ReviewAccess $access)
    {
    }

    public function handle(Request $request, Closure $next)
    {
        $workspace = $request->route('workspace');

        if (! $workspace instanceof \App\Models\Workspace) {
            abort(404);
        }

        $user = EnsureDocumentStudioAccess::user($request);

        if ($user === null) {
            abort(401);
        }

        abort_unless($user->ownsWorkspace($workspace), 403, trans('review.not_member'));
        abort_unless($this->access->userCanUse($user, $workspace), 403, trans('review.not_available'));
        abort_if(! $request->isMethodSafe() && $workspace->isReadonlyUser($user), 403, trans('review.read_only'));
        if (in_array($request->route()?->getName(), self::CHECKS, true) && $this->access->pausedFor($user)) {
            throw new HttpResponseException(response()->json([
                'message' => trans('review.paused'),
                'code' => self::PAUSED,
            ], 403));
        }

        return $next($request);
    }
}
