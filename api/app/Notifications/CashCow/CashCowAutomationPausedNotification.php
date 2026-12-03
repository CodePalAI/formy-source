<?php

namespace App\Notifications\CashCow;

use App\Mail\OpenFormMailMessage;
use App\Mail\SalesDigestMail;
use App\Models\CashCow\CashCowAutomation;
use App\Models\CashCow\CashCowStore;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * An after-purchase rule paused itself: what happened, and how to resume.
 * Sent to the workspace admins at most once a day per rule and reason.
 */
class CashCowAutomationPausedNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public $locale = 'he';

    public function __construct(
        public readonly CashCowAutomation $automation,
        public readonly CashCowStore $store,
        public readonly string $reason,
    ) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $store = (string) ($this->store->name ?: $this->store->cashcow_store_id);
        $form = (string) ($this->automation->form?->title ?: '');

        return (new OpenFormMailMessage())
            ->subject(trans('messages.cashcow.mail.paused.subject', ['store' => trim(strip_tags($store))]))
            ->line(trans('messages.cashcow.mail.paused.intro', [
                'store' => self::isolate($store),
                'form' => self::isolate($form),
            ]))
            ->line(trans('messages.cashcow.pause_reasons.'.$this->reason))
            ->line(trans('messages.cashcow.mail.paused.resume'));
    }

    /** @return array<string,mixed> */
    public function toArray(object $notifiable): array
    {
        return ['cashcow_automation_id' => $this->automation->id, 'reason' => $this->reason];
    }

    private static function isolate(string $value): string
    {
        return "\u{2068}".SalesDigestMail::md($value)."\u{2069}";
    }
}
