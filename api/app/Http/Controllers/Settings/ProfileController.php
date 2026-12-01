<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Service\Auth\EmailVerificationSender;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Plans\NativeEntitlementChanges;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Validation\ValidationException;
use Tymon\JWTAuth\Exceptions\JWTException;
use Tymon\JWTAuth\JWTGuard;

class ProfileController extends Controller
{
    /**
     * How many wrong current-password attempts are allowed before the email
     * change is shut for an hour. Low on purpose: the person typing here has
     * already proven they know the password once, at login.
     */
    private const REAUTH_MAX_ATTEMPTS = 5;

    /**
     * Update the user's profile information.
     *
     * @return \Illuminate\Http\Response
     */
    public function update(Request $request)
    {
        $user = $request->user();

        $requestedEmail = $request->input('email');
        $emailChanged = is_string($requestedEmail)
            && strtolower(trim($requestedEmail)) !== strtolower((string) $user->email);

        $rules = [
            'name' => 'required',
            'email' => 'required|email|unique:users,email,' . $user->id,
        ];

        // Only demanded when it can actually be checked, so the form never asks
        // a Google-signup account for a password it does not have.
        if ($emailChanged && $user->canChangeEmail()) {
            $rules['current_password'] = ['required', 'string'];
        }

        $this->validate($request, $rules);

        // Apply throttling only if email is changing
        if ($emailChanged) {
            // Re-authenticate before letting the address move. An open session
            // is otherwise enough to redirect the account to an attacker's
            // inbox and then take it over through the reset flow.
            if (!$user->canChangeEmail()) {
                throw ValidationException::withMessages([
                    'email' => [trans('messages.profile.email_requires_password')],
                ]);
            }

            $reauthKey = 'profile-email-reauth:' . $user->id;

            if (RateLimiter::tooManyAttempts($reauthKey, self::REAUTH_MAX_ATTEMPTS)) {
                throw new ThrottleRequestsException(trans('messages.profile.too_many_attempts'));
            }

            if (!Hash::check((string) $request->input('current_password'), (string) $user->password)) {
                RateLimiter::hit($reauthKey, 3600);

                throw ValidationException::withMessages([
                    'current_password' => [trans('messages.profile.current_password_incorrect')],
                ]);
            }

            RateLimiter::clear($reauthKey);

            $key = 'profilechange:' . $user->id;
            $attempts = RateLimiter::attempts($key);

            if ($attempts >= 2) {
                throw new ThrottleRequestsException(trans('messages.profile.too_many_attempts'));
            }

            RateLimiter::hit($key, 3600); // 1 hour
        }

        if (! $emailChanged) {
            // The address stays, so its verified status is left out of the
            // write: a stale null here must never undo a verification that
            // landed after this request loaded the user.
            return tap($user)->update(['name' => $request->name]);
        }

        $previousEmail = (string) $user->email;
        $this->changeEmail($request, $user, strtolower(trim((string) $request->input('email'))));
        $user->refresh();

        if ($user->email !== $previousEmail) {
            $user->sendEmailVerificationNotification(EmailVerificationSender::SOURCE_DASHBOARD);
        }

        return $user;
    }

    /**
     * Move the account to a new address, under the lock an email verification
     * takes (FORMY-PROFILE-VERIFY-LOST-UPDATE).
     *
     * The password check above is slow, and a verification of the old address
     * could commit while it runs. Eloquent writes only changed columns, so a
     * save from the stale model left that fresh `email_verified_at` in place
     * on the new address, which nobody had proven. Here the row is read again
     * under the lock and the new address is written as unverified from it.
     * The lock is taken through NativeEntitlementChanges, the order the
     * entitlement writers expect for an email change.
     *
     * Also refused under the lock: a password that is no longer the one just
     * checked, and a session ended since it was issued. Both mean an OAuth or
     * Fireberry claim landed in between, and the request must not undo it.
     */
    private function changeEmail(Request $request, User $user, string $email): User
    {
        $checkedPassword = (string) $user->password;

        return app(NativeEntitlementChanges::class)->run(
            [$user->id],
            [],
            function () use ($request, $user, $email, $checkedPassword): User {
                $current = app(UserAuthorizationLock::class)->acquire($user->id, true);

                if (! hash_equals((string) $current->password, $checkedPassword)) {
                    throw ValidationException::withMessages([
                        'current_password' => [trans('messages.profile.current_password_incorrect')],
                    ]);
                }
                if ($this->sessionEndedSince($current)) {
                    throw new AuthenticationException();
                }

                $current->name = $request->name;
                if ($email !== strtolower((string) $current->email)) {
                    // Verified status belongs to the address that was proven, not
                    // to the account. Carrying it across meant a user could point
                    // their account at an address they do not control and stay
                    // "verified" on it, and `WorkspaceUserController::addUser()`
                    // treats a user row for an address as proof enough to grant
                    // workspace membership outright.
                    $current->forceFill(['email' => $email, 'email_verified_at' => null]);
                }
                $current->save();

                return $current;
            },
            keyChangeUserIds: [$user->id],
        );
    }

    /** The request's JWT was issued before the account's sessions were ended. */
    private function sessionEndedSince(User $current): bool
    {
        $cutoff = $current->tokens_valid_after;
        $guard = auth('api');
        if ($cutoff === null || ! $guard instanceof JWTGuard) {
            return false;
        }

        try {
            $issuedAt = $guard->getPayload()->get('iat');
        } catch (JWTException) {
            // Not a JWT session (a personal access token, or a test login).
            return false;
        }

        return ! is_numeric($issuedAt) || (int) $issuedAt < $cutoff->getTimestamp();
    }
}
