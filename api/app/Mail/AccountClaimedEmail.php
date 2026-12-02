<?php

namespace App\Mail;

use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;

/**
 * "We secured your account": sent once to the address an OAuth sign-in or a
 * Fireberry code just claimed (UnverifiedAccountClaim), after the claim
 * commits. The provider is what the owner signed in with ("Google",
 * "Fireberry").
 * It says what was cut off, how to get a password and 2FA back, and where to
 * check who else can still reach the account. The button is a plain app URL
 * with no token: the reader signs in first.
 */
class AccountClaimedEmail extends OpenFormMail implements ShouldQueue
{
    use Queueable;
    use SerializesModels;

    public function __construct(public User $user, public string $provider)
    {
        $this->afterCommit();
    }

    public function build()
    {
        return $this->subject(trans('messages.mail.subject.account_claimed'))
            ->markdown('mail.user.account_claimed', [
                'provider' => $this->provider,
                'email' => $this->user->email,
                'url' => front_url('/home?workspace-settings=members'),
            ]);
    }
}
