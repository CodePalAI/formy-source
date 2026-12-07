<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;

class SupportContactMail extends OpenFormMail implements ShouldQueue
{
    use Queueable;
    use SerializesModels;

    public function __construct(public array $payload, public string $reference)
    {
    }

    public function build(): self
    {
        $topic = trans('messages.support_contact.topics.' . $this->payload['topic']);

        return $this
            ->markdown('mail.support.contact', [
                'payload' => $this->payload,
                'reference' => $this->reference,
                'topic' => $topic,
            ])
            ->subject(trans('messages.support_contact.mail_subject', [
                'app' => config('app.name'),
                'topic' => $topic,
                'reference' => $this->reference,
            ]))
            ->replyTo($this->payload['email'], $this->payload['name'] ?? null);
    }
}
