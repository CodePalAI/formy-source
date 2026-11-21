<?php

namespace App\Notifications\Morning;

use App\Mail\OpenFormMailMessage;
use App\Models\Morning\MorningDocumentIssuance;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Tells workspace admins that Formy does not know whether a document exists.
 *
 * The wording matters more than usual. An admin who reads this as "it failed"
 * will go and issue the document manually, and if the provider did in fact
 * create one, the customer now has two tax documents for one sale. So the
 * message says plainly that the answer is unknown, points at the one safe
 * action (check against Morning from the integration screen), and never
 * suggests re-issuing.
 */
class MorningUncertainIssuanceNotification extends Notification
{
    use Queueable;

    public function __construct(
        public readonly MorningDocumentIssuance $issuance,
        public readonly ?string $formName = null,
    ) {
    }

    /**
     * @return list<string>
     */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        return (new OpenFormMailMessage())
            ->subject(trans('messages.morning.uncertain.subject'))
            ->line(trans('messages.morning.uncertain.intro', [
                'form' => $this->formName ?? trans('messages.morning.uncertain.unknown_form'),
            ]))
            ->line(trans('messages.morning.uncertain.reference', [
                'reference' => $this->issuance->reference ?? '—',
            ]))
            ->line(trans('messages.morning.uncertain.action'))
            ->line(trans('messages.morning.uncertain.do_not_reissue'));
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(object $notifiable): array
    {
        return [
            'issuance_id' => $this->issuance->id,
            'reference' => $this->issuance->reference,
            'form_integration_id' => $this->issuance->form_integration_id,
        ];
    }
}
