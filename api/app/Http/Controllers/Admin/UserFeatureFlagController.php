<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\UserFeatureFlagRequest;
use App\Models\User;
use App\Service\Admin\AdminAuditLogger;
use App\Service\FeatureFlags\FeatureFlags;
use Illuminate\Http\JsonResponse;

/**
 * Per-account feature flags, as operated from the support desk.
 *
 * Read and write live together because the panel is a single toggle list: it
 * renders every declared flag with the customer's current state, so an
 * operator can see what they *could* grant, not only what is already on.
 *
 * Every write is audited. A flag can hand out an irreversible capability
 * (Morning issues tax documents), so "who turned this on, for whom, and why"
 * has to survive the person who did it.
 */
class UserFeatureFlagController extends Controller
{
    /**
     * Every declared flag with this user's current state.
     */
    public function index(User $user): JsonResponse
    {
        return response()->json([
            'user_id' => $user->id,
            // Surfaced so the panel can say "grants are currently disabled
            // install-wide" instead of showing toggles that quietly do
            // nothing. An operator who cannot tell the difference will file
            // the flag as broken.
            'system_enabled' => FeatureFlags::systemEnabled(),
            'flags' => FeatureFlags::stateForUser($user),
        ]);
    }

    /**
     * Switch one flag on or off for this user.
     */
    public function update(UserFeatureFlagRequest $request, User $user): JsonResponse
    {
        $flag = (string) $request->validated('flag');
        $enabled = (bool) $request->validated('enabled');
        $note = $request->validated('note');

        // Admins are staff accounts, not customers. Granting a commercial
        // capability to one is almost always a mis-click on the wrong row of
        // a search result, and the refusal is recorded so it is visible if it
        // was not.
        if ($user->admin) {
            AdminAuditLogger::logFailure(
                'user.feature_flag',
                targetType: $user,
                targetId: $user->id,
                summary: 'Refused to change a feature flag on an admin account',
                meta: ['flag' => $flag, 'enabled' => $enabled],
            );

            return $this->error([
                'message' => trans('messages.admin.feature_flag_admin_refused'),
            ], 403);
        }

        FeatureFlags::set($user, $flag, $enabled, $request->user(), is_string($note) ? $note : null);

        AdminAuditLogger::log(
            'user.feature_flag',
            targetType: $user,
            targetId: $user->id,
            summary: $enabled ? 'Feature flag enabled' : 'Feature flag disabled',
            meta: ['flag' => $flag, 'enabled' => $enabled, 'note' => $note],
        );

        return $this->success([
            'message' => trans($enabled
                ? 'messages.admin.feature_flag_enabled'
                : 'messages.admin.feature_flag_disabled'),
            'user_id' => $user->id,
            'system_enabled' => FeatureFlags::systemEnabled(),
            'flags' => FeatureFlags::stateForUser($user),
        ]);
    }
}
