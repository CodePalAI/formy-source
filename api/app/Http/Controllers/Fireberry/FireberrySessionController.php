<?php

namespace App\Http\Controllers\Fireberry;

use App\Http\Controllers\Controller;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Partners\PartnerConnection;
use App\Service\Fireberry\Auth\FireberryRefreshTokens;
use App\Service\Fireberry\Auth\FireberrySessionIssuer;
use App\Service\Fireberry\FireberryAvailability;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Sessions shared by the three components through the partitioned cookie.
 */
class FireberrySessionController extends Controller
{
    public function refresh(Request $request): JsonResponse
    {
        if (! FireberryAvailability::enabled()) {
            return response()->json(['message' => trans('fireberry.errors.unavailable'), 'code' => 'fireberry.unavailable'], 503);
        }

        $tokens = FireberryRefreshTokens::make();
        $presented = $request->cookies->get(FireberryRefreshTokens::cookieName());

        // A different Fireberry user (or organization) on this browser starts
        // signed out, and the cookie stays as it is for the person it belongs to.
        $owner = $tokens->owner(is_string($presented) ? $presented : null);
        if ($owner !== null && ! $this->claimMatches($request, $owner)) {
            return response()->json([
                'message' => trans('fireberry.errors.session_expired'),
                'code' => 'fireberry.session_other_user',
            ], 401)->header('Cache-Control', 'no-store');
        }

        $rotated = $tokens->rotate($presented);

        if ($rotated === null) {
            return response()->json([
                'message' => trans('fireberry.errors.session_expired'),
                'code' => 'fireberry.session_expired',
            ], 401)->withCookie($tokens->forgetCookie())->header('Cache-Control', 'no-store');
        }

        $identity = $rotated['identity'];
        /** @var PartnerConnection $connection */
        $connection = $identity->connection;

        if ($connection === null || $connection->status === PartnerConnection::STATUS_DISCONNECTED
            || ! FireberryAvailability::orgAllowed($connection->external_org_id)) {
            $tokens->revokeIdentity($identity);

            return response()->json([
                'message' => trans('fireberry.errors.session_expired'),
                'code' => 'fireberry.session_expired',
            ], 401)->withCookie($tokens->forgetCookie())->header('Cache-Control', 'no-store');
        }

        $response = FireberrySessionIssuer::make()->respond($identity, $connection, [
            'status' => $identity->status === FireberryIdentity::STATUS_ACTIVE ? 'connected' : 'pending_approval',
        ], withRefresh: false);

        return $response->withCookie($rotated['cookie']);
    }

    /**
     * The organization and Fireberry user a component says it runs as must
     * be the ones this session belongs to. Fireberry signs neither, so this
     * keeps two people on one browser apart; it is not proof of identity
     * (the emailed code and the popup are).
     */
    private function claimMatches(Request $request, FireberryIdentity $identity): bool
    {
        $claimedOrg = $request->input('org_id');
        if (is_string($claimedOrg) && $claimedOrg !== ''
            && PartnerConnection::normalizeOrgId($claimedOrg) !== $identity->connection?->external_org_id) {
            return false;
        }

        $claimedUser = $request->input('user_id');

        return ! (is_string($claimedUser) && $claimedUser !== ''
            && strtolower(trim($claimedUser)) !== strtolower((string) $identity->fireberry_user_id));
    }

    public function signout(Request $request): JsonResponse
    {
        $tokens = FireberryRefreshTokens::make();
        $presented = $request->cookies->get(FireberryRefreshTokens::cookieName());
        $rotated = is_string($presented) ? $tokens->rotate($presented) : null;

        if ($rotated !== null) {
            $tokens->revokeIdentity($rotated['identity']);
            FireberryIdentity::query()->whereKey($rotated['identity']->id)->increment('session_version');
        } else {
            $tokens->revokePresented($presented);
        }

        return response()->json(['status' => 'signed_out'])
            ->withCookie($tokens->forgetCookie())
            ->header('Cache-Control', 'no-store');
    }
}
