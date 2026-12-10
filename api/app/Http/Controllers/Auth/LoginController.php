<?php

namespace App\Http\Controllers\Auth;

use App\Exceptions\InvalidCredentialsException;
use App\Exceptions\VerifyEmailException;
use App\Http\Controllers\Auth\Traits\ManagesJWT;
use App\Http\Controllers\Controller;
use App\Rules\ValidReCaptcha;
use App\Service\Forms\CaptchaConfig;
use Illuminate\Auth\Events\Failed;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Foundation\Auth\AuthenticatesUsers;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;

class LoginController extends Controller
{
    use AuthenticatesUsers;
    use ManagesJWT {
        ManagesJWT::sendLoginResponse as traitSendLoginResponse;
    }

    /**
     * Wrong passwords for one address, from anywhere, before every further
     * attempt on it must carry a solved CAPTCHA, and the window they are
     * counted in.
     */
    public const ACCOUNT_FAILURES_BEFORE_CAPTCHA = 5;

    public const ACCOUNT_FAILURE_WINDOW_SECONDS = 3600;

    /**
     * Create a new controller instance.
     *
     * @return void
     */
    public function __construct()
    {
        $this->middleware('guest')->except('logout');
    }

    /**
     * Validate the request, and ask for a CAPTCHA once the address has had too
     * many wrong passwords from anywhere.
     *
     * The per-origin limiter below cannot see a guesser who spreads one
     * address's attempts over many origins. A hard per-address cap would, but
     * it is one any stranger can trip to lock the owner out (see
     * throttleKey()). A CAPTCHA stops the guessing and costs the owner one
     * click. The count is kept for every address typed, whether or not an
     * account has it, so asking for the CAPTCHA says nothing about who is
     * registered.
     *
     * Only where the API can verify a token: with no reCAPTCHA secret
     * configured (self-hosted, local) nothing changes.
     */
    protected function validateLogin(Request $request)
    {
        $request->validate([
            $this->username() => 'required|string',
            'password' => 'required|string',
        ]);

        // An origin already over its own limit gets the 429, not a CAPTCHA
        // check that would call Google on its behalf.
        if (! $this->accountNeedsCaptcha($request) || $this->hasTooManyLoginAttempts($request)) {
            return;
        }

        CaptchaConfig::warnIfUnrenderable('recaptcha');

        $request->validate(['g-recaptcha-response' => [new ValidReCaptcha()]]);
    }

    private function accountNeedsCaptcha(Request $request): bool
    {
        return CaptchaConfig::isVerifiable('recaptcha')
            && RateLimiter::attempts($this->accountFailureKey($request)) >= self::ACCOUNT_FAILURES_BEFORE_CAPTCHA;
    }

    private function accountFailureKey(Request $request): string
    {
        $email = strtolower(trim((string) $request->input($this->username())));

        return 'login-account:' . sha1($email !== '' ? $email : 'unknown');
    }

    /**
     * Count the failure against the origin, as before, and against the address
     * on its own for the CAPTCHA step-up. Never cleared by a success: a guesser
     * must not get a fresh allowance each time the owner signs in.
     */
    protected function incrementLoginAttempts(Request $request)
    {
        $this->limiter()->hit($this->throttleKey($request), $this->decayMinutes() * 60);
        RateLimiter::hit($this->accountFailureKey($request), self::ACCOUNT_FAILURE_WINDOW_SECONDS);
    }

    /**
     * Attempt to log the user into the application.
     *
     * @return bool
     */
    protected function attemptLogin(Request $request)
    {
        // Only set custom TTL if remember me is checked
        $guard = $this->guard();

        if ($request->remember) {
            // Use the extended TTL from config for "Remember me"
            $guard->setTTL(config('jwt.remember_ttl'));
        }

        $token = $guard->attempt($this->credentials($request));

        if (! $token) {
            return false;
        }

        $user = $this->guard()->user();
        if ($user instanceof MustVerifyEmail && ! $user->hasVerifiedEmail()) {
            return false;
        }

        // Blocked check is now handled in sendLoginResponseWithTwoFactorCheck
        $guard->setToken($token);

        return true;
    }

    /**
     * Get the needed authorization credentials from the request.
     *
     * @return array
     */
    protected function credentials(Request $request)
    {
        return [
            $this->username() => strtolower($request->get($this->username())),
            'password' => $request->password,
        ];
    }

    /**
     * Send the response after the user was authenticated.
     * Override to use centralized logic that handles 2FA and blocked user checks.
     *
     * @return \Illuminate\Http\JsonResponse
     */
    protected function sendLoginResponse(Request $request)
    {
        $this->clearLoginAttempts($request);

        $user = $this->guard()->user();

        // traitSendLoginResponse() automatically handles 2FA check and blocked user check
        return $this->traitSendLoginResponse($user, [
            'method' => 'password',
            'remember' => $request->remember ?? false,
        ]);
    }

    /**
     * Get the failed login response instance.
     *
     * @return \Illuminate\Http\JsonResponse
     *
     * @throws \Illuminate\Validation\ValidationException
     */
    protected function sendFailedLoginResponse(Request $request)
    {
        $credentials = $this->credentials($request);

        // Resolve the account the attempt was aimed at *before* announcing the
        // failure. `AuthAuditSubscriber` reads the event's user to record
        // `user_exists` — the field that separates "someone is guessing at a
        // real account" from "someone is spraying addresses" — and passing
        // null here made every row read `user_exists: false`, including
        // attempts against accounts that plainly exist. The lookup is needed a
        // few lines down for the blocked check anyway.
        $user = \App\Models\User::where($this->username(), $credentials[$this->username()])->first();

        // Like the success path, the JWT guard never fires this itself. A
        // rejected sign-in is the single most useful row in a security log —
        // it is how credential stuffing looks from the inside — so it has to be
        // announced explicitly. Fired before the branches below because every
        // one of them throws.
        event(new Failed('api', $user, $credentials));

        $guardUser = $this->guard()->user();
        if ($guardUser instanceof MustVerifyEmail && ! $guardUser->hasVerifiedEmail()) {
            throw VerifyEmailException::forUser($guardUser);
        }

        if ($user && $user->is_blocked) {
            throw ValidationException::withMessages([
                $this->username() => [trans('messages.auth.account_blocked')],
            ]);
        }

        throw InvalidCredentialsException::forField($this->username());
    }

    /**
     * Throttle per credential *and* origin.
     *
     * Keying on the email alone — as this did — means anyone who knows an
     * address can spend 5 wrong passwords a minute to keep its owner locked
     * out indefinitely, since the limiter cannot tell the attacker's requests
     * from the victim's. Adding the origin restores Laravel's default
     * composition and confines a burnt budget to whoever burnt it.
     *
     * This is safe despite `TrustProxies::$proxies = '*'`. Public traffic can
     * only reach the task through the ALB (infra/terraform/security_groups.tf
     * admits ingress solely from the ALB security group), and the ALB appends
     * the real client address to the right of any X-Forwarded-For the caller
     * supplies — which is the entry `$request->ip()` resolves to. A spoofed
     * header therefore shifts left and is ignored. Through the CloudFront
     * site distribution the right-most entry is CloudFront's edge, which
     * TrustProxies skips only when the request carries the distribution's
     * origin secret and the edge is a CloudFront address, and then only that
     * one hop, so the visitor CloudFront appended is the one resolved and the
     * same holds. The IP-keyed limiters already in use elsewhere
     * (`throttle:6,1` on verification resend) rest on the same guarantee.
     *
     * Deliberately no additional email-wide cap: any such cap is reachable by
     * an attacker and so reintroduces exactly the lockout removed here. What
     * the address gets instead is a CAPTCHA step-up (validateLogin()).
     */
    protected function throttleKey(Request $request)
    {
        $email = strtolower((string) $request->input($this->username()));

        return 'login:' . sha1(($email !== '' ? $email : 'unknown') . '|' . $request->ip());
    }

    /**
     * Log the user out of the application.
     *
     * @return \Illuminate\Http\Response
     */
    public function logout(Request $request)
    {
        $this->guard()->logout();

        return response()->json(['message' => trans('messages.auth.logged_out')]);
    }
}
