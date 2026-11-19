<?php

namespace App\Notifications\CashCow;

use App\Mail\OpenFormMailMessage;
use App\Mail\SalesDigestMail;
use App\Models\CashCow\CashCowStore;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * CashCow refused the store's credential: sends after purchase stop until the
 * merchant opens Formy from the store admin again, which hands over a new one.
 */
class CashCowAccessLostNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public $locale = 'he';

    public function __construct(public readonly CashCowStore $store) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $store = (string) ($this->store->name ?: $this->store->cashcow_store_id);

        return (new OpenFormMailMessage())
            ->subject(trans('messages.cashcow.mail.access_lost.subject', ['store' => trim(strip_tags($store))]))
            ->line(trans('messages.cashcow.mail.access_lost.intro', ['store' => "\u{2068}".SalesDigestMail::md($store)."\u{2069}"]))
            ->line(trans('messages.cashcow.mail.access_lost.fix'));
    }

    /** @return array<string,mixed> */
    public function toArray(object $notifiable): array
    {
        return ['cashcow_store_id' => $this->store->id];
    }
}
