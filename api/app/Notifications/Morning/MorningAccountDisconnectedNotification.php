<?php

namespace App\Notifications\Morning;

use App\Mail\OpenFormMailMessage;
use App\Mail\SalesDigestMail;
use App\Models\Morning\MorningConnection;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Tells every workspace admin that a Morning account was disconnected.
 *
 * Says what stops (forms using it no longer issue documents) and what stays
 * (history). The wording is the same whether or not Formy asked Morning to
 * remove the connection too, because the difference would reveal whether the
 * same Morning account is connected anywhere else in Formy.
 */
class MorningAccountDisconnectedNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public $locale = 'he';

    public function __construct(
        public readonly MorningConnection $morningConnection,
        public readonly ?string $actorName,
        public readonly ?string $workspaceName,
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
        $message = (new OpenFormMailMessage())
            ->subject(trans('messages.morning.partner.mail.disconnected.subject'))
            ->line(trans('messages.morning.partner.mail.disconnected.intro', [
                'email' => self::isolate((string) ($this->morningConnection->morning_email ?: $this->morningConnection->name)),
                'workspace' => self::isolate((string) $this->workspaceName),
            ]));

        if ($this->actorName) {
            $message->line(trans('messages.morning.partner.mail.disconnected.actor', ['name' => self::isolate((string) $this->actorName)]));
        }

        return $message
            ->line(trans('messages.morning.partner.mail.disconnected.consequence'))
            ->line(trans('messages.morning.partner.disconnect_scope'))
            ->action(trans('messages.morning.partner.mail.action'), front_url('/home?workspace-settings=morning'));
    }

    /**
     * A name, address or workspace title may be Latin inside a Hebrew line;
     * isolating it keeps its quotes and punctuation where they belong.
     */
    private static function isolate(string $value): string
    {
        // Typed by users and rendered as Markdown: escaped so a name cannot
        // turn into a link in someone's inbox.
        return "\u{2068}" . SalesDigestMail::md($value) . "\u{2069}";
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(object $notifiable): array
    {
        return ['connection_id' => $this->morningConnection->id];
    }
}
