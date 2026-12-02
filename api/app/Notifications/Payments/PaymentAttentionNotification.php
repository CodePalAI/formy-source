<?php

namespace App\Notifications\Payments;

use App\Mail\OpenFormMailMessage;
use App\Models\Forms\Form;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Tells workspace admins that a payment, or a form that takes payments,
 * needs a person: money arrived that does not match, a response was charged
 * twice, an amount could not be computed, the form stopped taking
 * responses, or a late payment took the form past its response limit.
 *
 * Each kind has its own copy under `messages.payments.alerts.{kind}`. The
 * copy leads with what happened to the business, then what to do.
 */
class PaymentAttentionNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public const NEEDS_REVIEW = 'needs_review';

    public const DUPLICATE_CHARGE = 'duplicate_charge';

    public const AMOUNT_REFUSED = 'amount_refused';

    public const FORM_UNAVAILABLE = 'form_unavailable';

    public const OVER_CAPACITY = 'over_capacity';

    /**
     * @param  array<string, string|int>  $replace  extra values for the copy
     */
    public function __construct(
        public readonly string $kind,
        public readonly Form $form,
        public readonly array $replace = [],
    ) {
    }

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $replace = ['form' => $this->form->title] + $this->replace;
        $key = 'messages.payments.alerts.'.$this->kind;

        return (new OpenFormMailMessage())
            ->subject(trans($key.'.subject', $replace))
            ->line(trans($key.'.intro', $replace))
            ->line(trans($key.'.action', $replace))
            ->action(trans($key.'.button', $replace), $this->link());
    }

    /** @return array<string, mixed> */
    public function toArray(object $notifiable): array
    {
        return ['kind' => $this->kind, 'form_id' => $this->form->id];
    }

    private function link(): string
    {
        return in_array($this->kind, [self::FORM_UNAVAILABLE, self::AMOUNT_REFUSED], true)
            ? front_url('forms/'.$this->form->slug.'/edit')
            : front_url('forms/'.$this->form->slug.'/show/submissions');
    }
}
