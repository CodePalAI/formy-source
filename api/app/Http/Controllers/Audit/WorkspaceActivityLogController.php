<?php

namespace App\Http\Controllers\Audit;

use App\Http\Controllers\Controller;
use App\Http\Resources\Workspace\ActivityLogResource;
use App\Models\AdminAuditLog;
use App\Models\Workspace;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

/**
 * The customer's own view of what happened in their workspace.
 *
 * Formy already kept an audit trail; what it never had was a way for the
 * person whose data it describes to read it. That gap was being sold as a
 * feature on the marketing site until it was removed, and this endpoint is
 * what makes the claim true rather than the copy quieter.
 *
 * What it is not: a record of who *read* answers. Support reads are written to
 * the application log by
 * {@see \App\Http\Middleware\ImpersonationMiddleware}, and impersonation
 * starts are recorded without a `workspace_id` at all, so neither can be
 * scoped to one customer here. Rows describing staff activity that *do* carry
 * a workspace are shown, labelled as staff. The distinction matters enough
 * that the feature is named an activity log and not an access log, and the
 * UI copy says so — promising "we log who accessed your data" while shipping
 * something narrower is the specific mistake this work exists to undo.
 *
 * Three gates, in order, and each one answers a different question:
 *
 *   1. `adminAction` — is the caller an admin *of this workspace*? Membership
 *      alone is not enough. The log names which colleague deleted a form and
 *      how many responses arrived; that is management information.
 *   2. `hasFeature` — is the workspace entitled? During rollout the plan
 *      matrix says false on every tier, so the account feature flag is the
 *      only grant. See `config/feature-flags.php`.
 *   3. The action allowlist, applied in SQL rather than after the fact, so an
 *      action outside it can never be counted, paginated over, or leaked by a
 *      future resource change.
 */
class WorkspaceActivityLogController extends Controller
{
    /**
     * The actions an owner may see, and the whole of it.
     *
     * Chosen by asking "is this about the workspace's own objects?", which is
     * why `user.*` and `security.credentials_changed` are absent even though
     * they can carry a `workspace_id`: those describe a colleague's personal
     * account — their email address changing is their business, not a line in
     * their employer's log.
     *
     * Adding an action here is a privacy decision, not a product one. It needs
     * a matching case in `ActivityLogResource` and a test asserting what the
     * new row exposes.
     */
    public const VISIBLE_ACTIONS = [
        'form.created',
        'form.deleted',
        'form.restored',
        'form.force_deleted',
        'submission.created',
        'submission.completed',
        'submission.deleted',
        'integration.created',
        'integration.deleted',
        'workspace.created',
        'workspace.updated',
        'workspace.deleted',
    ];

    public const FEATURE = 'activity_log';

    private const PER_PAGE = 30;
    private const MAX_PER_PAGE = 100;

    public function index(Request $request, Workspace $workspace): AnonymousResourceCollection
    {
        $this->authorize('adminAction', $workspace);

        abort_unless(
            $workspace->hasFeature(self::FEATURE),
            403,
            trans('messages.activity_log.not_available')
        );

        $request->validate([
            'per_page' => 'sometimes|integer|min:1|max:' . self::MAX_PER_PAGE,
            'action' => 'sometimes|string|in:' . implode(',', self::VISIBLE_ACTIONS),
        ]);

        $query = AdminAuditLog::forWorkspace($workspace->id)
            ->whereIn('action', self::VISIBLE_ACTIONS);

        // Narrowing, never widening: the requested action is validated against
        // the same constant the base query already filters on, so a filter can
        // only ever subtract from a set that is safe to begin with.
        if ($action = $request->string('action')->toString()) {
            $query->where('action', $action);
        }

        $rows = $query
            // `id` breaks ties so a page boundary cannot drop or repeat a row
            // when several land in the same second, which submissions do.
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->paginate((int) $request->integer('per_page', self::PER_PAGE));

        return ActivityLogResource::collection($rows);
    }
}
