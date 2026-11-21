<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use App\Service\Auth\EmailVerificationSender;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Validation\ValidationException;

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

        $updated = tap($user)->update([
            'name' => $request->name,
            'email' => strtolower(trim((string) $request->input('email'))),
            // Verified status belongs to the address that was proven, not to
            // the account. Carrying it across meant a user could point their
            // account at an address they do not control and stay "verified"
            // on it -- and `WorkspaceUserController::addUser()` treats the
            // existence of a user row for an address as proof enough to grant
            // workspace membership outright, so that became cross-tenant
            // access to another company's forms and submissions.
            'email_verified_at' => $emailChanged ? null : $user->email_verified_at,
        ]);

        if ($emailChanged) {
            $updated->sendEmailVerificationNotification(EmailVerificationSender::SOURCE_DASHBOARD);
        }

        return $updated;
    }
}
