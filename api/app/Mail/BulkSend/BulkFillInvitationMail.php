<?php

namespace App\Mail\BulkSend;

use App\Mail\OpenFormMail;
use App\Models\BulkSendRecipient;
use App\Models\Forms\Form;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;

/**
 * "Please fill this in" — the email carrying a bulk recipient's personal link.
 *
 * The sibling of {@see \App\Mail\Forms\SigningInvitationMail}, and it repeats
 * that class's two deliberate choices for the same reasons:
 *
 * 1. **Sender.** Sent from our own domain, naming the sender in the body
 *    and using their address as Reply-To. Sending *as* their address
 *    would fail DMARC on any properly configured domain and put the whole
 *    batch in spam — the single most common way this category of feature
 *    silently stops working in production.
 *
 * 2. **Locale.** Taken from configuration rather than hardcoded Hebrew,
 *    because a recipient list is not necessarily Hebrew-reading.
 *
 * What differs is the ask. A signing invitation says "a document is waiting
 * for your signature"; this one says "we need you to fill something in". Those
 * are not interchangeable, and a recipient who opens a blank form after being
 * told a document awaits their signature assumes something has gone wrong.
 */
class BulkFillInvitationMail extends OpenFormMail implements ShouldBeEncrypted, ShouldQueue
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public BulkSendRecipient $recipient,
        public Form $form,
        public string $fillUrl,
        public ?string $senderName = null,
        public ?string $senderEmail = null,
        public bool $isReminder = false,
        public ?string $orderNumber = null,
    ) {
        $this->locale = config('app.locale', 'he');
    }

    public function build()
    {
        $mail = $this->markdown('mail.bulk-send.fill-invitation', [
            'recipient' => $this->recipient,
            'form' => $this->form,
            'fillUrl' => $this->fillUrl,
            'senderName' => $this->senderName,
            'isReminder' => $this->isReminder,
            'orderNumber' => $this->orderNumber,
        ])->subject(trans(
            match (true) {
                $this->isReminder => 'messages.mail.subject.bulk_fill_reminder',
                $this->orderNumber !== null => 'messages.mail.subject.bulk_fill_order',
                default => 'messages.mail.subject.bulk_fill_invitation',
            },
            [
                'form' => $this->form->title,
                'sender' => $this->senderName ?: config('app.name'),
                'order' => $this->orderNumber,
            ],
            $this->locale
        ));

        if ($this->senderEmail) {
            $mail->replyTo($this->senderEmail, $this->senderName ?: $this->senderEmail);
        }

        return $mail;
    }
}
