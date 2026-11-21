<?php

namespace App\Mail;

use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * The six digits that let an author finish publishing without leaving the page.
 *
 * Not queued, unlike most of our mail: somebody is watching a modal waiting for
 * this, and a code that arrives a queue-cycle later has already lost the moment
 * it exists to save.
 */
class EmailVerificationCodeMail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public User $owner,
        public string $code,
        public int $ttlMinutes,
    ) {
    }

    public function build()
    {
        return $this
            ->markdown('mail.user.email-verification-code', [
                'name' => $this->owner->name,
                'code' => $this->code,
                'ttlMinutes' => $this->ttlMinutes,
            ])
            ->subject(trans('messages.mail.subject.email_verification_code', ['code' => $this->code]));
    }
}
