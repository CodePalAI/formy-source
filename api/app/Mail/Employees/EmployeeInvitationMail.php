<?php

namespace App\Mail\Employees;

use App\Mail\OpenFormMail;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;

/**
 * The email that brings a hire to their onboarding portal: the invitation, a
 * reminder or a request to fix one document. HR writes the subject and body
 * (settings' message templates, already filled in with the first name, the
 * organisation and the link); this only lays them out with the button.
 *
 * Like BulkFillInvitationMail it is sent from our own domain, with the
 * organisation named in the body and HR's address as Reply-To, so it does not
 * fail DMARC. It carries no model, only the rendered strings, and nothing from
 * the employee file beyond the first name.
 */
class EmployeeInvitationMail extends OpenFormMail implements ShouldBeEncrypted, ShouldQueue
{
    use Queueable;

    /** @param list<string> $paragraphs */
    public function __construct(
        public string $mailSubject,
        public array $paragraphs,
        public string $portalUrl,
        public string $orgName,
        public ?string $expiresOn = null,
        public ?string $replyToEmail = null,
    ) {
        $this->locale = config('app.locale', 'he');
    }

    public function build()
    {
        $mail = $this->markdown('mail.employees.invitation', [
            'paragraphs' => $this->paragraphs,
            'portalUrl' => $this->portalUrl,
            'orgName' => $this->orgName,
            'expiresOn' => $this->expiresOn,
        ])->subject($this->mailSubject);

        if ($this->replyToEmail) {
            $mail->replyTo($this->replyToEmail, $this->orgName);
        }

        return $mail;
    }
}
