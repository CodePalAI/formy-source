<?php

namespace App\Http\Controllers\Review;

use App\Http\Controllers\Controller;
use App\Http\Middleware\EnsureDocumentStudioAccess;
use App\Models\Review\ReviewDocument;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * Shared plumbing for "עין שנייה". Access is decided once, by the
 * `review.access` middleware on the route group; this resolves the
 * workspace-scoped document a route names and 404s anything outside it
 * (including an id that is not a UUID).
 */
abstract class ReviewController extends Controller
{
    protected function user(Request $request): User
    {
        $user = EnsureDocumentStudioAccess::user($request);
        abort_if($user === null, 401);

        return $user;
    }

    protected function document(Workspace $workspace, string $id, bool $withTrashed = false): ReviewDocument
    {
        abort_unless(Str::isUuid($id), 404);
        $query = ReviewDocument::query()->forWorkspace($workspace)->whereKey($id);
        if ($withTrashed) {
            $query->withTrashed();
        }

        return $query->firstOr(fn () => abort(404, trans('review.document.not_found')));
    }
}
