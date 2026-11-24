<?php

namespace App\Mail\Forms;

use App\Mail\OpenFormMail;
use App\Models\Forms\Form;
use Illuminate\Queue\SerializesModels;

/**
 * One-time code emailed to a signer to verify their identity before they
 * electronically sign a form. Intentionally NOT queued: the code must reach the
 * signer immediately while they wait on the signing page.
 */
class SignerIdentityCodeMail extends OpenFormMail
{
    use SerializesModels;

    public function __construct(
        public Form $form,
        public string $code,
        public int $expiresInSeconds,
    ) {
    }

    /**
     * Build the message.
     *
     * @return $this
     */
    public function build()
    {
        return $this
            ->markdown('mail.signature.identity-code', [
                'form' => $this->form,
                'code' => $this->code,
                'expiresMinutes' => (int) ceil($this->expiresInSeconds / 60),
            ])
            ->subject(trans('messages.mail.subject.signer_identity_code'));
    }
}
