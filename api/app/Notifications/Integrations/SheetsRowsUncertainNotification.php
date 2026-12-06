<?php

namespace App\Notifications\Integrations;

use App\Mail\OpenFormMailMessage;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Service\Integrations\Sheets\SheetsProtocol;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Tells workspace admins that Formy cannot tell whether a response reached the
 * sheet.
 *
 * The wording carries the whole message. An owner who reads this as "it
 * failed" will paste the response in by hand, and if the append did land they
 * now have two sets of the same amounts in their books — the exact outcome
 * this feature was built to prevent. So it says plainly that the answer is
 * unknown, names the one safe action (look at the sheet), and never suggests
 * re-sending.
 */
class SheetsRowsUncertainNotification extends Notification
{
    use Queueable;

    public function __construct(
        public readonly SheetsSubmissionDelivery $delivery,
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
        $receiptBased = $this->delivery->protocol_version === SheetsProtocol::VERSION;

        return (new OpenFormMailMessage())
            ->subject(trans('messages.sheets_delivery.uncertain.subject'))
            ->line(trans('messages.sheets_delivery.uncertain.intro', [
                'form' => $this->formName ?? trans('messages.sheets_delivery.unknown_form'),
            ]))
            ->line(trans(($receiptBased ? 'integrations' : 'messages') . '.sheets_delivery.uncertain.reference', [
                'reference' => $this->delivery->response_ref ?? '—',
                'rows' => (int) $this->delivery->expected_rows,
            ]))
            ->line(trans(($receiptBased ? 'integrations' : 'messages') . '.sheets_delivery.uncertain.action'))
            ->line(trans('messages.sheets_delivery.uncertain.do_not_resend'));
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(object $notifiable): array
    {
        return [
            'delivery_id' => $this->delivery->getKey(),
            'reference' => $this->delivery->response_ref,
            'form_integration_id' => $this->delivery->form_integration_id,
        ];
    }
}
