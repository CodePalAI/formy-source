<?php

namespace App\Mail\Forms;

use App\Mail\OpenFormMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;

/**
 * "Everyone has signed" — or "this one is not going ahead".
 *
 * Sent to every party that took part, not only the owner. Someone who signed
 * a document two weeks ago has no way to find out how it ended otherwise, and
 * "did that ever get approved?" is the question this feature exists to stop
 * people having to ask.
 */
class SigningOutcomeMail extends OpenFormMail implements ShouldQueue
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public Form $form,
        public FormSubmission $submission,
        public string $outcome,
        public string $recipientLocale = 'he',
        public ?string $declinedBy = null,
        public ?string $reason = null,
    ) {
        $this->locale = $recipientLocale;
    }

    public function build()
    {
        $completed = $this->outcome === 'completed';

        return $this->markdown('mail.signing.outcome', [
            'form' => $this->form,
            'completed' => $completed,
            'declinedBy' => $this->declinedBy,
            'reason' => $this->reason,
        ])->subject(trans(
            $completed
                ? 'messages.mail.subject.signing_completed'
                : 'messages.mail.subject.signing_declined',
            ['form' => $this->form->title],
            $this->locale
        ));
    }
}
