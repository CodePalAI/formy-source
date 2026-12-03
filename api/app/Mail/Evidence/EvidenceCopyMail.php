<?php

namespace App\Mail\Evidence;

use App\Models\Evidence\EvidenceRequest;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Mail\Mailable;
use Illuminate\Queue\SerializesModels;

class EvidenceCopyMail extends Mailable implements ShouldBeEncrypted
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public EvidenceRequest $request,
        public string $link,
        public ?string $recipientMasked = null,
    ) {
    }

    public function build(): self
    {
        return $this->subject(trans('evidence_copy.mail.subject'))
            ->view('emails.evidence.copy')
            ->with([
                'request' => $this->request,
                'link' => $this->link,
                'recipientMasked' => $this->recipientMasked,
                'expiresDays' => (int) config('evidence.copy.email_days', 7),
            ]);
    }
}
