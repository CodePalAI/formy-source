<?php

namespace App\Notifications;

use App\Mail\OpenFormMailMessage;
use Illuminate\Auth\Notifications\ResetPassword as Notification;

class ResetPassword extends Notification
{
    public $locale = 'he';

    /**
     * Build the mail representation of the notification.
     *
     * @param  mixed  $notifiable
     * @return \Illuminate\Notifications\Messages\MailMessage
     */
    public function toMail($notifiable)
    {
        $expireMinutes = config('auth.passwords.'.config('auth.defaults.passwords').'.expire');

        return (new OpenFormMailMessage())
            ->subject(trans('passwords.reset_email_subject', ['app' => config('app.name')]))
            ->greeting(trans('passwords.reset_email_headline'))
            ->preheader(trans('passwords.reset_email_preheader', ['count' => $expireMinutes]))
            ->line(trans('passwords.reset_email_intro'))
            ->action(trans('passwords.reset_email_action'), front_url('password/reset/'.$this->token).'?email='.urlencode($notifiable->email))
            ->line(trans('passwords.reset_email_expire', ['count' => $expireMinutes]))
            ->line(trans('passwords.reset_email_outro'));
    }
}
