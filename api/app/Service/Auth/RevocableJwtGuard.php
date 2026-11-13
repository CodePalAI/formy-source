<?php

namespace App\Service\Auth;

use App\Models\User;
use Tymon\JWTAuth\JWTGuard;

/**
 * The `api` guard, with one rule added: a JWT issued before the user's
 * `tokens_valid_after` no longer authenticates.
 *
 * JWTs are stateless, so this cut-off is the only way to end every session
 * a user has open at once. It is set when an OAuth sign-in claims an account
 * whose address was never verified (OAuthUserService), so whoever registered
 * that address loses the sessions they opened. Refreshing goes through
 * user() too, so a cut-off token cannot be swapped for a new one.
 *
 * `iat` has whole-second precision, so the cut-off is stored truncated to the
 * second and a token issued in that same second still passes. That is the
 * token the claiming sign-in itself issues.
 */
class RevocableJwtGuard extends JWTGuard
{
    public function user()
    {
        if ($this->user !== null) {
            return $this->user;
        }

        $user = parent::user();

        if ($user instanceof User && $this->issuedBeforeCutoff($user)) {
            $this->user = null;

            return null;
        }

        return $user;
    }

    private function issuedBeforeCutoff(User $user): bool
    {
        $cutoff = $user->tokens_valid_after;
        if ($cutoff === null) {
            return false;
        }

        $issuedAt = $this->jwt->getPayload()->get('iat');

        return ! is_numeric($issuedAt) || (int) $issuedAt < $cutoff->getTimestamp();
    }
}
