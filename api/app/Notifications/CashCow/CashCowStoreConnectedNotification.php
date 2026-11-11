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
 * Tells every workspace admin that a CashCow store was connected.
 *
 * A connected store can show the workspace's forms on its storefront and, once
 * a rule is set, send documents to its customers in the workspace's name, so
 * the people responsible for the workspace hear about it whoever clicked —
 * with a way to undo it if it was not them.
 */
class CashCowStoreConnectedNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public $locale = 'he';

    public function __construct(
        public readonly CashCowStore $store,
        public readonly ?string $workspaceName,
        public readonly ?string $linkedByName,
    ) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $message = (new OpenFormMailMessage())
            ->subject(trans('messages.cashcow.mail.connected.subject', [
                'store' => self::plain((string) ($this->store->name ?: $this->store->cashcow_store_id)),
            ]))
            ->line(trans('messages.cashcow.mail.connected.intro', [
                'store' => self::isolate((string) ($this->store->name ?: $this->store->cashcow_store_id)),
                'workspace' => self::isolate((string) $this->workspaceName),
            ]));

        if ($this->linkedByName) {
            $message->line(trans('messages.cashcow.mail.connected.by', ['name' => self::isolate($this->linkedByName)]));
        }

        if ($url = $this->store->primaryUrl()) {
            $message->line(trans('messages.cashcow.mail.connected.address', ['url' => self::isolate($url)]));
        }

        return $message
            ->line(trans('messages.cashcow.mail.connected.not_you', [
                'support' => (string) config('formy.support_email', 'support@formy.co.il'),
            ]))
            ->action(trans('messages.cashcow.mail.action'), front_url('/home?workspace-settings=cashcow'));
    }

    /** @return array<string,mixed> */
    public function toArray(object $notifiable): array
    {
        return ['cashcow_store_id' => $this->store->id];
    }

    /** User-typed text inside a Hebrew line: isolated, and escaped so it cannot become a link. */
    private static function isolate(string $value): string
    {
        return "\u{2068}".SalesDigestMail::md($value)."\u{2069}";
    }

    private static function plain(string $value): string
    {
        return trim(preg_replace('/\s+/u', ' ', strip_tags($value)) ?? '');
    }
}
