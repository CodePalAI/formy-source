<?php

namespace App\Rules;

/**
 * Single source of truth for the account password policy.
 *
 * The policy deliberately stops at "long enough, and not a single character
 * class" instead of demanding an uppercase/digit/symbol mix. NIST SP 800-63B
 * advises against composition rules: they nudge people toward `Password1!`
 * while rejecting long, genuinely strong passwords, and every rejection is a
 * dead end for a user who already picked something good.
 *
 * Each rule carries its own message (see `custom.password.*` in the validation
 * lang files) so a rejection says which requirement failed, rather than the
 * generic "the password format is invalid" that a bare `regex` rule produces.
 */
class PasswordRules
{
    public const MIN_LENGTH = 8;

    /**
     * At least one letter and one digit, in any order and any script — Hebrew
     * letters count. This is the one composition rule we keep, purely to block
     * `12345678` and `password` without a breach-list lookup.
     */
    public const COMPOSITION_REGEX = '/^(?=.*\p{L})(?=.*\d).+$/u';

    /**
     * @param  bool  $confirmed  Whether a matching `*_confirmation` field is required.
     * @return array<int, string>
     */
    public static function rules(bool $confirmed = true): array
    {
        $rules = [
            'required',
            'string',
            'min:' . self::MIN_LENGTH,
            'max:255',
            'regex:' . self::COMPOSITION_REGEX,
        ];

        if ($confirmed) {
            $rules[] = 'confirmed';
        }

        return $rules;
    }
}
