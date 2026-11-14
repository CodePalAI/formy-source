<?php

namespace App\Http\Controllers\Auth;

use App\Exceptions\InvalidCredentialsException;
use App\Exceptions\VerifyEmailException;
use App\Http\Controllers\Auth\Traits\ManagesJWT;
use App\Http\Controllers\Controller;
use Illuminate\Auth\Events\Failed;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Foundation\Auth\AuthenticatesUsers;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class LoginController extends Controller
{
    use AuthenticatesUsers;
    use ManagesJWT {
        ManagesJWT::sendLoginResponse as traitSendLoginResponse;
    }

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
     * an attacker and so reintroduces exactly the lockout removed here.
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
