<?php

namespace App\Exceptions;

use Illuminate\Validation\ValidationException;

/**
 * A sign-in rejected because the credentials did not match.
 *
 * This is the one login failure the user can fix on their own, and the only
 * one where offering "reset your password" is the right thing to say — a
 * blocked account or an unverified address each need a different answer. The
 * response therefore carries an `error_code` so the sign-in form can tell them
 * apart without string-matching a translated sentence.
 *
 * The wording deliberately does not reveal whether the address is registered:
 * `LoginController` reaches this point for an unknown address and a wrong
 * password alike, and keeping one message for both is what stops the form
 * becoming an account-enumeration oracle.
 */
class InvalidCredentialsException extends ValidationException
{
    public const ERROR_CODE = 'invalid_credentials';

    public static function forField(string $field): static
    {
        return static::withMessages([
            $field => [trans('auth.failed')],
        ]);
    }

    /**
     * Mirror Laravel's own validation payload and append the code, so every
     * caller that already reads `message` / `errors` keeps working unchanged.
     */
    public function render($request)
    {
        return response()->json([
            'message' => $this->getMessage(),
            'errors' => $this->errors(),
            'error_code' => self::ERROR_CODE,
        ], $this->status);
    }
}
