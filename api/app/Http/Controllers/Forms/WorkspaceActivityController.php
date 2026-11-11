<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Resources\WorkspaceActivityResource;
use App\Models\Forms\FormSubmission;
use App\Models\Workspace;
use Illuminate\Http\JsonResponse;

/**
 * Recent-activity feed for the dashboard home: the latest completed submissions
 * across every form in the workspace, newest first.
 *
 * Returns metadata only (which form, when) — never submission answers — so the
 * feed is safe to render in the dashboard chrome.
 */
class WorkspaceActivityController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth');
    }

    public function index(Workspace $workspace): JsonResponse
    {
        $this->authorize('ownsWorkspace', $workspace);

        $formIds = $workspace->forms()->pluck('id');

        if ($formIds->isEmpty()) {
            return WorkspaceActivityResource::collection([])->response();
        }

        $submissions = FormSubmission::query()
            ->whereIn('form_id', $formIds)
            ->where('status', FormSubmission::STATUS_COMPLETED)
            ->with('form:id,title,slug')
            ->latest('created_at')
            ->latest('id')
            ->paginate(15);

        return WorkspaceActivityResource::collection($submissions)->response();
    }
}
