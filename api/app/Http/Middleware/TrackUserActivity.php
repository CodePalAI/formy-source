<?php

namespace App\Http\Middleware;

use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * Records a lightweight "last seen" activity signal for authenticated users.
 *
 * The backoffice previously had no real activity column and proxied dormancy
 * off the last created form. This gives operators an accurate active/dormant
 * view and powers the retention trend chart.
 *
 * The write is throttled (at most once per {@see self::THROTTLE_MINUTES} per
 * user) and issued as a bare query-builder update so it never bumps
 * `updated_at`, fires model events, or adds meaningful latency. Impersonated
 * sessions are skipped so an operator reviewing an account does not make a
 * dormant user look active.
 */
class TrackUserActivity
{
    /**
     * How often this signal may be rewritten.
     *
     * Public because it is also the signal's *resolution*: a reader that
     * compares `last_seen_at` to a window shorter than this will call an active
     * person idle. {@see \App\Service\Email\Recovery\RecoveryStateResolver}.
     *
     * A minute, rather than the quarter-hour this started at, because the
     * backoffice now renders the value as a live online/offline state and a
     * signal that may be fifteen minutes stale cannot answer "is this person
     * here right now". The extra cost is small and worth naming so nobody has
     * to re-derive it: the throttle is checked against the already-loaded
     * model, so a shorter window buys no additional reads, only writes — one
     * bare, indexed, event-free `UPDATE` per active user per minute. At a
     * thousand concurrent users that is under twenty writes a second.
     */
    public const THROTTLE_MINUTES = 1;

    public function handle(Request $request, Closure $next)
    {
        $this->touch();

        return $next($request);
    }

    private function touch(): void
    {
        try {
            if (!Auth::guard('api')->check()) {
                return;
            }

            if ($this->isImpersonating()) {
                return;
            }

            /** @var User $user */
            $user = Auth::guard('api')->user();

            $lastSeen = $user->last_seen_at;
            if ($lastSeen !== null && $lastSeen->gt(now()->subMinutes(self::THROTTLE_MINUTES))) {
                return;
            }

            // Bare update: no timestamps, no model events, single indexed write.
            User::query()->whereKey($user->getKey())->update(['last_seen_at' => now()]);
            $user->setAttribute('last_seen_at', now());
        } catch (\Throwable) {
            // Activity tracking is best-effort; never let it break a request.
        }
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
