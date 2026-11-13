<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Auth\Traits\ManagesJWT;
use App\Http\Controllers\Controller;
use App\Rules\PasswordRules;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;
use Tymon\JWTAuth\Exceptions\JWTException;

class PasswordController extends Controller
{
    use ManagesJWT;

    /**
     * Update the user's password.
     *
     * A new password ends every JWT issued before it (tokens_valid_after, read
     * by RevocableJwtGuard), so whoever knew the old one is signed out
     * everywhere. The session that made the change gets a fresh token in the
     * response, keeping its remember-me intent, and stays signed in. Personal
     * access tokens are integrations the user created on purpose and are left
     * as they are.
     *
     * @return \Illuminate\Http\JsonResponse
     */
    public function update(Request $request)
    {
        $this->validate($request, [
            'current_password' => 'required',
            'password' => PasswordRules::rules(),
        ]);

        // Verify current password matches
        if (!Hash::check($request->current_password, $request->user()->password)) {
            throw ValidationException::withMessages([
                'current_password' => [trans('messages.two_factor.current_password_incorrect')],
            ]);
        }

        $user = $request->user();

        /** @var \Tymon\JWTAuth\JWTGuard $guard */
        $guard = auth('api');
        try {
            $payload = ($guard->user()?->is($user) ?? false) ? $guard->payload() : null;
        } catch (JWTException) {
            // Signed in some other way (a personal access token): no JWT to renew.
            $payload = null;
        }
        // An impersonation token is not swapped for a plain one: that would drop
        // the claims that mark and audit the impersonation. It ends instead.
        $signedInWithJwt = $payload !== null && ! $payload->get('impersonating');
        $remember = $signedInWithJwt && (bool) $payload->get('rmb');

        $user->forceFill([
            'password' => bcrypt($request->password),
            'tokens_valid_after' => now()->startOfSecond(),
        ])->save();

        if (! $signedInWithJwt) {
            return response()->json(null, 204);
        }

        return response()->json($this->issueJwt($user, $remember));
    }
}
