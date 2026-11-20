<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Service\Activity\PageActivity;
use App\Service\Auth\CurrentActor;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * The page heartbeat: "this signed-in tab is on this page".
 *
 * Feeds the admin users console's current page and page history (see
 * {@see PageActivity}). Sent by every signed-in tab, whatever its cookie
 * choice; it sets no cookie and answers with no content.
 *
 * It is not activity in the `last_seen_at` / presence sense: the route skips
 * TrackUserActivity, and this never touches either column, so an open tab
 * cannot hold off a recovery email by itself.
 *
 * Impersonated sessions are acknowledged and dropped: an operator reading an
 * account must never become that person's page history.
 */
class PageActivityController extends Controller
{
    public function store(Request $request, PageActivity $activity)
    {
        $user = $this->resolveUser($request);

        if (! $user instanceof User) {
            return response()->json(['message' => trans('messages.auth.unauthenticated')], 401);
        }

        if ($this->impersonating()) {
            return response()->noContent();
        }

        $data = $request->validate([
            // A route pattern, not an address: letters, digits and the
            // brackets a pattern uses for its parameters. Anything that could
            // carry a query, a fragment or an encoded value is refused.
            'path' => ['required', 'string', 'max:255', 'regex:/^\/[A-Za-z0-9._~\-\/\[\]]*$/'],
            'route' => ['nullable', 'string', 'max:120', 'regex:/^[A-Za-z0-9._\-]+$/'],
            'tab' => ['nullable', 'string', 'min:8', 'max:64', 'regex:/^[A-Za-z0-9\-]+$/'],
        ]);

        $activity->record($user, $data['path'], $data['route'] ?? null, $data['tab'] ?? null);

        return response()->noContent();
    }

    private function resolveUser(Request $request): ?User
    {
        $user = app(CurrentActor::class)->user();

        if ($user instanceof User) {
            return $user;
        }

        $requestUser = $request->user();

        return $requestUser instanceof User ? $requestUser : null;
    }

    /**
     * Fails closed: claims that cannot be read are treated as impersonation,
     * so a malformed token is never recorded as the account holder.
     */
    private function impersonating(): bool
    {
        $guard = Auth::guard('api');

        if (! $guard->check() || $guard->getToken() === null) {
            return false;
        }

        try {
            $payload = $guard->payload();

            return (bool) $payload->get('impersonating')
                || (bool) $payload->get('admin_impersonating')
                || $payload->get('impersonator_id') !== null;
        } catch (\Throwable) {
            return true;
        }
    }
}
