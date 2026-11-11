<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Service\Auth\CurrentActor;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * "Somebody is at the keyboard."
 *
 * The one thing the recovery emails need that the server cannot work out for
 * itself. An API request proves a browser is open; it does not distinguish a
 * person mid-sentence in the form editor from a tab left running overnight
 * beside a background poll — and the difference between those two decides
 * whether "need a hand getting started?" reads as help or as an insult.
 *
 * Everything about this endpoint is deliberately minimal:
 *
 *  - It accepts no input. There is nothing a client could send that we would
 *    want to believe; the only fact recorded is the server's own clock.
 *  - It returns no content. A presence ping is not a question.
 *  - It writes at most once a minute per user, and never bumps `updated_at`,
 *    fires model events or touches the analytics `last_seen_at`.
 *  - Impersonated sessions are ignored, so an operator reading somebody's
 *    account cannot make that person look busy and silence their own reminders.
 *
 * Absence of a ping is never treated as proof of absence — a closed laptop
 * reports nothing. See RecoveryPolicy's inactivity grace.
 */
class PresenceController extends Controller
{
    /**
     * Least time between two writes for one user.
     *
     * The client already self-throttles to a minute; this is the half of that
     * contract the server enforces, so a modified or looping client costs one
     * indexed update per minute rather than one per request.
     */
    private const THROTTLE_SECONDS = 55;

    public function store(Request $request)
    {
        $user = $this->resolveUser($request);

        if (! $user instanceof User) {
            return response()->json(['message' => trans('messages.auth.unauthenticated')], 401);
        }

        if ($this->isImpersonating()) {
            return response()->noContent();
        }

        $now = now();
        $last = $user->last_present_at;

        if ($last !== null && $last->gt($now->copy()->subSeconds(self::THROTTLE_SECONDS))) {
            return response()->noContent();
        }

        // Bare query-builder update, matching TrackUserActivity: no timestamps,
        // no events, one indexed write. Presence must never be the reason a
        // request is slow.
        User::query()->whereKey($user->getKey())->update(['last_present_at' => $now]);
        $user->setAttribute('last_present_at', $now);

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

    private function isImpersonating(): bool
    {
        try {
            $payload = Auth::guard('api')->getPayload();

            return (bool) ($payload->get('impersonating') || $payload->get('admin_impersonating'));
        } catch (\Throwable) {
            return false;
        }
    }
}
