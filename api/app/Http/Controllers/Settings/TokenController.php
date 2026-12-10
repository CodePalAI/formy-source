<?php

namespace App\Http\Controllers\Settings;

use App\Enums\AccessTokenAbility;
use App\Http\Requests\CreateTokenRequest;
use App\Http\Resources\TokenResource;
use Illuminate\Foundation\Auth\Access\AuthorizesRequests;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\PersonalAccessToken;

class TokenController
{
    use AuthorizesRequests;

    private const REAUTH_MAX_ATTEMPTS = 5;

    public function index()
    {
        return TokenResource::collection(
            Auth::user()->tokens()->get()
        );
    }

    /**
     * A token outlives the session that made it: a password reset ends every
     * session but leaves tokens working, because they are integrations the
     * owner made on purpose. So whoever holds an open session (a shared
     * laptop, a stolen token) must not be able to mint one without knowing
     * the password, as with an email change (ProfileController). Accounts
     * created through Google have no password to ask for.
     */
    public function store(CreateTokenRequest $request)
    {
        $user = Auth::user();

        if ($user->canChangeEmail()) {
            $key = 'token-create-reauth:' . $user->id;

            if (RateLimiter::tooManyAttempts($key, self::REAUTH_MAX_ATTEMPTS)) {
                throw new ThrottleRequestsException(trans('messages.profile.too_many_attempts'));
            }

            if (! Hash::check((string) $request->input('current_password'), (string) $user->password)) {
                RateLimiter::hit($key, 3600);

                throw ValidationException::withMessages([
                    'current_password' => [trans('messages.profile.current_password_incorrect')],
                ]);
            }

            RateLimiter::clear($key);
        }

        $token = $user->createToken(
            $request->input('name'),
            AccessTokenAbility::allowed($request->input('abilities'))
        );

        return response()->json([
            'token' => $token->plainTextToken,
            'message' => trans('messages.settings_token.created'),
        ]);
    }

    public function destroy(PersonalAccessToken $token)
    {
        $this->authorize('delete', $token);

        $token->delete();

        return response()->json();
    }
}
