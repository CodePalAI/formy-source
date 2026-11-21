<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\UserReviewAccessRequest;
use App\Models\User;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Review\ReviewAccess;
use Illuminate\Http\JsonResponse;

/**
 * "עין שנייה" for one account, as switched from the support desk.
 *
 * The switch opens or closes the proposal review for every workspace the
 * account administers: the same allowlist `php artisan review:access --user`
 * keeps, never an account feature flag, because flags are inputs to the
 * native entitlement seal and opening a pilot must not need a re-seal.
 * Every write is audited: a check sends a customer's clients' health
 * declarations to the AI provider, so "who opened this, for whom, and why"
 * has to survive the person who did it.
 */
class UserReviewAccessController extends Controller
{
    public function __construct(private ReviewAccess $access)
    {
    }

    public function index(User $user): JsonResponse
    {
        return response()->json(['user_id' => $user->id] + $this->access->stateForUser($user));
    }

    public function update(UserReviewAccessRequest $request, User $user): JsonResponse
    {
        $enabled = (bool) $request->validated('enabled');
        $note = $request->validated('note');
        $note = is_string($note) && trim($note) !== '' ? trim($note) : null;

        if ($this->access->administeredWorkspaces($user)->isEmpty()) {
            return $this->error(['message' => trans('messages.admin.review_access_no_workspace')], 422);
        }

        $changed = $enabled
            ? $this->access->enableForUser($user, $request->user(), $note)
            : $this->access->disableForUser($user);

        AdminAuditLogger::log(
            'user.review_access',
            targetType: $user,
            targetId: $user->id,
            summary: $enabled ? 'Proposal review opened (admin panel)' : 'Proposal review closed (admin panel)',
            meta: ['enabled' => $enabled, 'note' => $note, 'workspace_ids' => $changed],
        );

        return $this->success([
            'message' => trans($enabled ? 'messages.admin.review_access_enabled' : 'messages.admin.review_access_disabled'),
            'user_id' => $user->id,
        ] + $this->access->stateForUser($user));
    }
}
