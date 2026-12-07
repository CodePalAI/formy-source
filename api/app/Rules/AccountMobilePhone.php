<?php

namespace App\Rules;

use App\Models\Messaging\AccountMessagingConsent;
use App\Service\Auth\AccountPhone;
use App\Services\Messaging\AccountConsent;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * The account holder's mobile number, as typed on the register form, the
 * phone step or the account settings. Messages are the ones the client shows
 * verbatim, so they name the format rather than the rule.
 *
 * A landline is refused with the reason the person was given for the number:
 * the WhatsApp video only under a notice that promises it, and a plain
 * request for a mobile number under any other (or no) notice.
 */
class AccountMobilePhone implements ValidationRule
{
    public function __construct(private readonly mixed $notice = null)
    {
    }

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        $problem = AccountPhone::problem($value);

        if ($problem === AccountPhone::PROBLEM_NOT_MOBILE) {
            $fail(trans($this->promisesVideo()
                ? 'messages.auth.phone.not_mobile'
                : 'messages.auth.phone.not_mobile_contact'));
        } elseif ($problem !== null) {
            $fail(trans('messages.auth.phone.invalid'));
        }
    }

    private function promisesVideo(): bool
    {
        return app(AccountConsent::class)->grants($this->notice, AccountMessagingConsent::PURPOSE_ACCOUNT_WELCOME);
    }
}
