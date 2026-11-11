<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * The code that proves someone in Formy may connect this Morning email.
 *
 * Sent to the Morning address itself, before Formy asks Morning for an
 * approval. It names who asked and from which workspace, so the owner of an
 * address that was typed by somebody else knows to ignore it. Not queued:
 * the requester is waiting on the connect screen for it.
 */
class MorningEmailOwnershipCodeMail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public string $code,
        public int $ttlMinutes,
        public string $requesterName,
        public string $workspaceName,
    ) {
    }

    public function build()
    {
        return $this
            ->markdown('mail.morning.ownership-code', [
                'code' => $this->code,
                'ttlMinutes' => $this->ttlMinutes,
                // Both are typed by whoever asked, and this goes to an address
                // they chose: Markdown-escaped so a name cannot become a link,
                // and isolated because either may be Latin in a Hebrew line.
                'requester' => "\u{2068}" . SalesDigestMail::md($this->requesterName) . "\u{2069}",
                'workspace' => "\u{2068}" . SalesDigestMail::md($this->workspaceName) . "\u{2069}",
            ])
            ->subject(trans('messages.morning.partner.ownership.subject', ['code' => $this->code]));
    }
}
