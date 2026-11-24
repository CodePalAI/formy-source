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
 * Tells every workspace admin that a CashCow store is no longer connected,
 * and what stopped because of it.
 */
class CashCowStoreDisconnectedNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public $locale = 'he';

    public function __construct(
        public readonly CashCowStore $store,
        public readonly ?string $workspaceName,
        public readonly ?string $byName,
        public readonly string $via,
    ) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $store = (string) ($this->store->name ?: $this->store->cashcow_store_id);

        $message = (new OpenFormMailMessage())
            ->subject(trans('messages.cashcow.mail.disconnected.subject', ['store' => trim(strip_tags($store))]))
            ->line(trans('messages.cashcow.mail.disconnected.intro', [
                'store' => self::isolate($store),
                'workspace' => self::isolate((string) $this->workspaceName),
            ]));

        $message->line($this->byName
            ? trans('messages.cashcow.mail.disconnected.by', ['name' => self::isolate($this->byName)])
            : trans('messages.cashcow.mail.disconnected.from_cashcow'));

        return $message
            ->line(trans('messages.cashcow.mail.disconnected.effect'))
            ->line(trans('messages.cashcow.mail.disconnected.reconnect'));
    }

    /** @return array<string,mixed> */
    public function toArray(object $notifiable): array
    {
        return ['cashcow_store_id' => $this->store->id, 'via' => $this->via];
    }

    private static function isolate(string $value): string
    {
        return "\u{2068}".SalesDigestMail::md($value)."\u{2069}";
    }
}
