<?php

namespace App\Notifications\Morning;

use App\Mail\OpenFormMailMessage;
use App\Models\Workspace;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Tells workspace admins that Morning stopped issuing because the plan no
 * longer includes it.
 *
 * Sent once per downgrade episode, not once per submission: a busy form would
 * otherwise mail the customer hundreds of times about a single billing change.
 * The message deliberately promises nothing will be issued automatically when
 * they upgrade — that backlog is theirs to review, because every row in it is
 * a tax document waiting to happen.
 */
class MorningPausedNotification extends Notification implements ShouldQueue
{
    use Queueable;

    public $locale = 'he';

    public function __construct(
        public readonly Workspace $workspace,
        public readonly int $pausedCount,
    ) {
    }

    /**
     * @return array<int, string>
     */
    public function via($notifiable): array
    {
        return ['mail'];
    }

    public function toMail($notifiable): MailMessage
    {
        return (new OpenFormMailMessage())
            ->subject(trans('messages.morning.paused.subject'))
            ->greeting(trans('messages.morning.paused.greeting'))
            ->line(trans('messages.morning.paused.body', ['workspace' => $this->workspace->name]))
            ->line(trans('messages.morning.paused.count', ['count' => $this->pausedCount]))
            ->line(trans('messages.morning.paused.no_auto'))
            ->action(trans('messages.morning.paused.action'), front_url('/home'));
    }
}
