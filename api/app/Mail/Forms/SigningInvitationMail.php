<?php

namespace App\Mail\Forms;

use App\Mail\OpenFormMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\Signing\SigningInvitationContent;
use App\Services\Signing\SigningReminderSnapshot;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;

/**
 * "Please sign this" — the email that carries the signing link.
 *
 * Two things here are deliberate and easy to get wrong:
 *
 * 1. **Locale.** {@see OpenFormMail} hardcodes Hebrew, which is right for our
 *    own customers and wrong for their counterparties. A participant may be an
 *    external supplier or a foreign client; sending them a legal request in a
 *    language they cannot read is worse than not sending it, because they will
 *    ignore it and the owner will believe it is being handled.
 *
 * 2. **Sender.** The message goes out from our own domain, naming the owner
 *    in the body and using their address as Reply-To. Sending *as* the
 *    owner's address would fail DMARC on any properly configured domain and
 *    land the whole chain in spam — the single most common way this feature
 *    silently stops working in production.
 */
class SigningInvitationMail extends OpenFormMail implements ShouldBeEncrypted, ShouldQueue
{
    use Queueable;
    use SerializesModels;

    protected ?SigningReminderSnapshot $reminderSnapshot = null;

    public function __construct(
        public FormSubmissionParticipant $participant,
        public Form $form,
        public string $signingUrl,
        public ?string $ownerName = null,
        public ?string $ownerEmail = null,
    ) {
        $this->locale = $participant->locale ?: config('app.locale', 'he');
    }

    public function withReminderSnapshot(SigningReminderSnapshot $snapshot): self
    {
        if ($snapshot->value('form_id') !== $this->form->id
            || $snapshot->value('participant_id') !== $this->participant->id
            || $snapshot->value('submission_id') !== $this->participant->form_submission_id) {
            throw new \InvalidArgumentException('Reminder mail does not match its native target.');
        }
        $this->reminderSnapshot = $snapshot;
        $this->locale = $snapshot->value('locale');
        $this->signingUrl = $snapshot->value('signing_url');
        $this->ownerName = $snapshot->value('owner_name');
        $this->ownerEmail = $snapshot->value('owner_email');

        return $this;
    }

    public function build()
    {
        $participant = $this->reminderSnapshot === null ? $this->participant : (object) [
            'action' => $this->reminderSnapshot->value('action'),
            'name' => $this->reminderSnapshot->value('name'),
        ];
        $form = $this->reminderSnapshot === null ? $this->form : (object) [
            'title' => $this->reminderSnapshot->value('form_title'),
        ];
        $applicationName = $this->reminderSnapshot?->value('app_name') ?? config('app.name');
        $mail = $this->markdown('mail.signing.invitation', [
            'participant' => $participant,
            'form' => $form,
            'signingUrl' => $this->signingUrl,
            'ownerName' => $this->ownerName ?: $applicationName,
            'expiresAt' => $this->reminderSnapshot?->expiresAt() ?? $this->participant->token_expires_at,
            'isSignature' => $participant->action === FormSigningStep::ACTION_SIGN,
            'isCopy' => $participant->action === FormSigningStep::ACTION_CC,
        ])->subject(SigningInvitationContent::subject(
            $participant->action,
            $form->title,
            $this->ownerName ?: $applicationName,
            $this->locale,
        ));

        if ($this->ownerEmail) {
            $mail->replyTo($this->ownerEmail, $this->ownerName ?: $this->ownerEmail);
        }

        return $mail;
    }
}
