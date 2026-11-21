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
 * Tells every workspace admin that a Morning account was connected — and,
 * as `toMorningAccount`, the Morning account's own address when that is not
 * an admin.
 *
 * A connection can issue tax documents in that business's name, so the
 * people responsible for the workspace hear about it whoever clicked, with
 * a way to undo it if it was not them; and the account owner learns which
 * workspace, and who, now has it.
 */
class MorningAccountConnectedNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public $locale = 'he';

    /**
     * Named `morningConnection` rather than `connection`: the Queueable trait
     * already owns a `$connection` property (the queue connection name).
     */
    public function __construct(
        public readonly MorningConnection $morningConnection,
        public readonly ?string $requesterName,
        public readonly ?string $workspaceName,
        public readonly ?string $requesterEmail = null,
        public readonly bool $toMorningAccount = false,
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
        if ($this->toMorningAccount) {
            return $this->toMorningAccountMail();
        }

        $message = (new OpenFormMailMessage())
            ->subject(trans('messages.morning.partner.mail.connected.subject'))
            ->line(trans('messages.morning.partner.mail.connected.intro', [
                'email' => self::isolate((string) $this->morningConnection->morning_email),
                'workspace' => self::isolate((string) $this->workspaceName),
            ]));

        if ($this->requesterName) {
            $message->line(trans('messages.morning.partner.mail.connected.requester', ['name' => self::isolate((string) $this->requesterName)]));
        }

        if (!$this->morningConnection->isProduction()) {
            $message->line(trans('messages.morning.partner.mail.sandbox_note'));
        }

        return $message
            ->line(trans('messages.morning.partner.mail.connected.not_you', [
                'support' => (string) config('formy.support_email', 'support@formy.co.il'),
            ]))
            ->action(trans('messages.morning.partner.mail.action'), front_url('/home?workspace-settings=morning'));
    }

    private function toMorningAccountMail(): MailMessage
    {
        $message = (new OpenFormMailMessage())
            ->subject(trans('messages.morning.partner.mail.owner.subject'))
            ->line(trans('messages.morning.partner.mail.owner.intro', [
                'email' => self::isolate((string) $this->morningConnection->morning_email),
                'workspace' => self::isolate((string) $this->workspaceName),
            ]));

        if ($this->requesterName || $this->requesterEmail) {
            $message->line(trans('messages.morning.partner.mail.owner.requester', [
                'name' => self::isolate((string) ($this->requesterName ?: $this->requesterEmail)),
                'email' => self::isolate((string) ($this->requesterEmail ?: '—')),
            ]));
        }

        if (!$this->morningConnection->isProduction()) {
            $message->line(trans('messages.morning.partner.mail.sandbox_note'));
        }

        return $message->line(trans('messages.morning.partner.mail.owner.not_you', [
            'support' => (string) config('formy.support_email', 'support@formy.co.il'),
        ]));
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
