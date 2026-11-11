<?php

namespace App\Notifications\Payments;

use App\Mail\OpenFormMailMessage;
use App\Models\Payments\PaymentConnection;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Tells workspace admins that Cardcom stopped accepting the stored API name.
 *
 * Leads with the consequence (forms stop accepting responses) rather than
 * the technical failure, like Morning's equivalent. Queued, because a
 * respondent's payment attempt can be what notices it.
 */
class PaymentConnectionInvalidNotification extends Notification implements ShouldQueue
{
    use Queueable;

    /** Not `$connection`: Queueable already owns that property. */
    public function __construct(public readonly PaymentConnection $paymentConnection)
    {
    }

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        return (new OpenFormMailMessage())
            ->subject(trans('messages.payments.connection_invalid.subject'))
            ->line(trans('messages.payments.connection_invalid.intro', [
                'label' => $this->paymentConnection->label,
                'terminal' => $this->paymentConnection->account_identifier,
            ]))
            ->line(trans('messages.payments.connection_invalid.consequence'))
            ->line(trans('messages.payments.connection_invalid.action'))
            ->action(trans('messages.payments.connection_invalid.button'), front_url('/home?workspace-settings=payments'));
    }

    /** @return array<string, mixed> */
    public function toArray(object $notifiable): array
    {
        return [
            'connection_id' => $this->paymentConnection->public_id,
            'status' => $this->paymentConnection->status,
        ];
    }
}
