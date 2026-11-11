<?php

namespace App\Mail;

use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

class UserUnblockedEmail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public User $user;
    public string $reason;

    /**
     * Create a new message instance.
     *
     * @return void
     */
    public function __construct(User $user, string $reason)
    {
        $this->user = $user;
        $this->reason = $reason;
    }

    /**
     * Build the message.
     *
     * @return $this
     */
    public function build()
    {
        return $this->subject(trans('messages.mail.subject.user_unblocked'))
            ->markdown('mail.user.unblocked');
    }
}
