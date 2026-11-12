<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Service\Activity\PageActivity;

/**
 * One account's current page and recent pages, for the users console's
 * inspector. Admin-only, like the rest of the directory; polled while the
 * inspector is open, so it is never cached.
 */
class UserPageActivityController extends Controller
{
    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(User $user, PageActivity $activity)
    {
        $now = now();

        return response()->json([
            'user_id' => $user->id,
            'current' => $activity->currentPage($user, $now),
            'pages' => $activity->history($user, PageActivity::HISTORY_LIMIT, $now),
            'retention_days' => PageActivity::RETENTION_DAYS,
            'generated_at' => $now->toIso8601String(),
        ])->header('Cache-Control', 'private, no-store');
    }
}
