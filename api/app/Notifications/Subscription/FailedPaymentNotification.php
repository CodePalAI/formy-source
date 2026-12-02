<?php

namespace App\Notifications\Subscription;

use App\Mail\OpenFormMailMessage;
use App\Models\Billing\Subscription;
use App\Service\Billing\PaymentMethodUpdateLink;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Notification;

class FailedPaymentNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public $locale = 'he';

    public function __construct(
        public readonly ?int $subscriptionId = null,
        public readonly ?string $transactionId = null,
    ) {
    }

    public function shouldSend($notifiable, string $channel): bool
    {
        return isset($this->subscriptionId, $this->transactionId) && Subscription::query()
            ->whereKey($this->subscriptionId)
            ->where('billable_type', $notifiable->getMorphClass())
            ->where('billable_id', $notifiable->getKey())
            ->where('status', 'past_due')
            ->where('past_due_transaction_id', $this->transactionId)
            ->exists();
    }

    /**
     * Get the notification's delivery channels.
     *
     * @param  mixed  $notifiable
     * @return array
     */
    public function via($notifiable)
    {
        return ['mail'];
    }

    /**
     * Get the mail representation of the notification.
     *
     * @param  mixed  $notifiable
     * @return \Illuminate\Notifications\Messages\MailMessage
     */
    public function toMail($notifiable)
    {
        $appName = config('app.name');
        return (new OpenFormMailMessage())
            ->subject(trans('messages.mail.subject.failed_payment'))
            ->greeting(trans('messages.mail.failed_payment.greeting', ['app' => $appName]))
            ->line(trans('messages.mail.failed_payment.body', ['app' => $appName]))
            ->action(trans('messages.mail.failed_payment.action', ['app' => $appName]), PaymentMethodUpdateLink::url());
    }
}
