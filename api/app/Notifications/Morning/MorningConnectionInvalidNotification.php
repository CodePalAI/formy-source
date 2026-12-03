<?php

namespace App\Notifications\Morning;

use App\Mail\OpenFormMailMessage;
use App\Models\Morning\MorningConnection;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Tells workspace admins that the Morning credentials stopped working.
 *
 * Nothing is at risk of duplication here — a connection Morning refuses cannot
 * create anything — but every qualifying submission is silently not being
 * invoiced until someone replaces the key, so the message leads with that
 * consequence rather than with the technical failure.
 */
class MorningConnectionInvalidNotification extends Notification
{
    use Queueable;

    /**
     * Named `morningConnection` rather than `connection`: the Queueable trait
     * already owns a `$connection` property (the queue connection name), and
     * PHP refuses the composition outright.
     */
    public function __construct(public readonly MorningConnection $morningConnection)
    {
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
        return (new OpenFormMailMessage())
            ->subject(trans('messages.morning.connection_invalid.subject'))
            ->line(trans('messages.morning.connection_invalid.intro', [
                'name' => $this->morningConnection->name,
            ]))
            ->line(trans('messages.morning.connection_invalid.consequence'))
            ->line(trans('messages.morning.connection_invalid.action'));
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(object $notifiable): array
    {
        return [
            'connection_id' => $this->morningConnection->id,
            'status' => $this->morningConnection->status,
        ];
    }
}
