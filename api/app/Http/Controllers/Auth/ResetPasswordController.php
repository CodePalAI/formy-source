<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Rules\PasswordRules;
use Illuminate\Foundation\Auth\ResetsPasswords;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

class ResetPasswordController extends Controller
{
    use ResetsPasswords;

    /**
     * Create a new controller instance.
     *
     * @return void
     */
    public function __construct()
    {
        $this->middleware('guest');
    }

    /**
     * Get the password reset validation rules.
     *
     * The trait defaults to `Rules\Password::defaults()`, which only enforces a
     * length. That let a password rejected at sign-up sail through a reset (and
     * made the strength hints on the reset page describe rules nobody checked).
     * Every entry point that sets a password now shares one policy.
     *
     * @return array
     */
    protected function rules()
    {
        return [
            'token' => 'required',
            'email' => 'required|email',
            'password' => PasswordRules::rules(),
        ];
    }

    /**
     * Get the credentials the password broker resets against.
     *
     * Same normalization as ForgotPasswordController: the address is stored
     * lowercased and Postgres compares case-sensitively, so a user who retypes
     * their address with different capitalization on the reset page would be
     * handed "this password reset token is invalid" for a perfectly good token.
     */
    protected function credentials(Request $request)
    {
        return array_merge(
            $request->only('password', 'password_confirmation', 'token'),
            ['email' => strtolower(trim((string) $request->input('email')))],
        );
    }

    /**
     * Set the user's password, and end every JWT issued before the reset.
     *
     * A reset is how an owner takes an account back from someone who knew the
     * old password, so that person's open sessions must end with it
     * (tokens_valid_after, read by RevocableJwtGuard). The reset itself hands
     * out no token: the user signs in with the new password.
     */
    protected function setUserPassword($user, $password)
    {
        $user->password = Hash::make($password);
        $user->tokens_valid_after = now()->startOfSecond();
    }

    /**
     * Get the response for a successful password reset.
     *
     * @param  string  $response
     * @return \Illuminate\Http\RedirectResponse
     */
    protected function sendResetResponse(Request $request, $response)
    {
        return ['status' => trans($response)];
    }

    /**
     * Get the response for a failed password reset.
     *
     * @param  string  $response
     * @return \Illuminate\Http\RedirectResponse
     */
    protected function sendResetFailedResponse(Request $request, $response)
    {
        return response()->json(['email' => trans($response)], 400);
    }
}
