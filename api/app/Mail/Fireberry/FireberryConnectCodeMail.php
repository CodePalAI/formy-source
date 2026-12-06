<?php

namespace App\Mail\Fireberry;

use App\Mail\OpenFormMail;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * The code a Fireberry user types into the Formy panel to prove their email.
 *
 * Not queued: someone is looking at six empty boxes waiting for it.
 */
class FireberryConnectCodeMail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public ?string $name,
        public string $code,
        public int $ttlMinutes,
    ) {
    }

    public function build()
    {
        return $this
            ->markdown('mail.fireberry.connect-code', [
                'name' => $this->name,
                'code' => $this->code,
                'ttlMinutes' => $this->ttlMinutes,
            ])
            ->subject(trans('fireberry.mail.connect_code.subject', ['code' => $this->code]));
    }
}
