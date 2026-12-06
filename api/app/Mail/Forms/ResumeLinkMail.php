<?php

namespace App\Mail\Forms;

use App\Mail\OpenFormMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormResumeLink;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;

/**
 * "שמירה והמשך אחר כך": the link back to a draft the respondent just saved.
 *
 * Sent from Formy's own address, with no Reply-To: anybody can ask a public
 * form for this mail, to any address, so it must not hand them the owner's.
 * The respondent asked for it on the spot, which makes it transactional.
 *
 * The link is a key to somebody's answers: the queued job is encrypted, so
 * the token is never readable in the queue or in a failed job's payload, and
 * the email ledger keeps the body with the token blanked out
 * (StampOutgoingEmail::redactKeys).
 */
class ResumeLinkMail extends OpenFormMail implements ShouldBeEncrypted, ShouldQueue
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public Form $form,
        public FormResumeLink $link,
        public string $resumeUrl,
        string $locale = 'he',
        public bool $hasSignature = false,
        public bool $hasFiles = false,
    ) {
        $this->locale = $locale;
    }

    public function build()
    {
        $expiresOn = $this->link->expires_at->copy()
            ->setTimezone('Asia/Jerusalem')
            ->locale($this->locale)
            ->isoFormat('LL');

        return $this->markdown('mail.form.resume-link', [
            'formTitle' => (string) $this->form->title,
            'resumeUrl' => $this->resumeUrl,
            'expiresOn' => $expiresOn,
            'hasSignature' => $this->hasSignature,
            'hasFiles' => $this->hasFiles,
        ])->subject(__('messages.save_for_later.mail.subject', ['form' => $this->form->title]));
    }
}
