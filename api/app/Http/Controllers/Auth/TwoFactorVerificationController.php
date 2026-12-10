<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Auth\Traits\ManagesJWT;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Service\Auth\NativeOAuthLoginAttempt;
use App\Service\Auth\OAuthAuthenticationProvenance;
use App\Service\Auth\TwoFactorAuthService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;

class TwoFactorVerificationController extends Controller
{
    use ManagesJWT;

    // Per account, across every pending login: a correct password resets the
    // login throttle and mints a fresh pending token each time, so the
    // per-token limit alone would let someone who has the password keep
    // guessing codes. Ten tries in fifteen minutes, then the account's codes
    // are closed until the window ends.
    public const ACCOUNT_MAX_ATTEMPTS = 10;

    public const ACCOUNT_DECAY_SECONDS = 900;

    public static function accountThrottleKey(int|string $userId): string
    {
        return '2fa_verify_user:' . $userId;
    }

    public function __construct(
        private TwoFactorAuthService $twoFactorService
    ) {
    }

    /**
     * Verify 2FA code during login and complete authentication.
     */
    public function verify(Request $request)
    {
        $request->validate([
            'pending_auth_token' => 'required|string',
            'code' => 'required|string|min:6|max:8', // Supports both TOTP (6) and recovery codes (8)
        ]);

        // Rate limiting - use pending_auth_token to limit per-session, with IP as fallback
        $key = '2fa_verify:' . ($request->pending_auth_token ? sha1($request->pending_auth_token) : $request->ip());
        if (RateLimiter::tooManyAttempts($key, 5)) {
            $seconds = RateLimiter::availableIn($key);
            throw ValidationException::withMessages([
                'code' => [trans('messages.two_factor.too_many_attempts_seconds', ['seconds' => $seconds])],
            ]);
        }

        RateLimiter::hit($key, 60); // 5 attempts per minute

        // Get pending auth data
        $pendingAuth = $this->twoFactorService->getPendingAuth($request->pending_auth_token);

        if (!$pendingAuth) {
            throw ValidationException::withMessages([
                'pending_auth_token' => [trans('messages.two_factor.session_invalid')],
            ]);
        }

        $accountKey = self::accountThrottleKey($pendingAuth['user_id'] ?? 'unknown');
        if (RateLimiter::tooManyAttempts($accountKey, self::ACCOUNT_MAX_ATTEMPTS)) {
            $this->twoFactorService->clearPendingAuth($request->pending_auth_token);
            throw ValidationException::withMessages([
                'code' => [trans('messages.two_factor.too_many_attempts_seconds', ['seconds' => RateLimiter::availableIn($accountKey)])],
            ]);
        }
        RateLimiter::hit($accountKey, self::ACCOUNT_DECAY_SECONDS);

        if (array_key_exists(NativeOAuthLoginAttempt::CACHE_KEY, $pendingAuth)) {
            try {
                $completed = app(OAuthAuthenticationProvenance::class)->completeMfa(
                    $pendingAuth,
                    $request->pending_auth_token,
                    $request->code,
                    fn (User $actor): array => $this->issueJwt($actor, (bool) ($pendingAuth['remember'] ?? false)),
                );
            } catch (\Throwable $exception) {
                auth('api')->forgetUser();
                auth('api')->unsetToken();
                throw $exception;
            }
            $this->twoFactorService->clearPendingAuth($request->pending_auth_token);
            RateLimiter::clear($accountKey);

            return response()->json($completed['token_data'] + ['user' => $completed['user']]);
        }

        // Get user
        $user = \App\Models\User::find($pendingAuth['user_id']);

        if (!$user) {
            throw ValidationException::withMessages([
                'pending_auth_token' => [trans('messages.two_factor.user_not_found')],
            ]);
        }

        // Verify code (TOTP or recovery code - validateTwoFactorCode handles both automatically)
        if (!$user->validateTwoFactorCode($request->code)) {
            throw ValidationException::withMessages([
                'code' => [trans('messages.two_factor.code_invalid')],
            ]);
        }

        // Clear pending auth
        $this->twoFactorService->clearPendingAuth($request->pending_auth_token);
        RateLimiter::clear($accountKey);

        // Issue JWT token, honouring the remember-me choice made at login time.
        $tokenData = $this->issueJwt($user, (bool) ($pendingAuth['remember'] ?? false));

        return response()->json($tokenData + [
            'user' => $user,
        ]);
    }
}
