<?php

namespace App\Notifications\Forms;

use App\Mail\OpenFormMailMessage;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Notification;

class MobileEditorEmail extends Notification implements ShouldQueue
{
    use Queueable;

    public $locale = 'he';

    protected $slug;

    /**
     * Create a new notification instance.
     *
     * @param string $slug
     * @return void
     */
    public function __construct($slug)
    {
        $this->slug = $slug;
    }

    /**
     * Get the notification's delivery channels.
     *
     * @param mixed $notifiable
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
        return (new OpenFormMailMessage())
            ->subject(trans('messages.mail.subject.mobile_editor'))
            ->line(trans('messages.mail.mobile_editor.line1'))
            ->line(trans('messages.mail.mobile_editor.line2'))
            ->line(trans('messages.mail.mobile_editor.line3'))
            ->action(trans('messages.mail.mobile_editor.action'), front_url('forms/' . $this->slug . '/edit'));
    }
}
