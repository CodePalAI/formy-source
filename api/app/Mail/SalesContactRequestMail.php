<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Storage;

/**
 * Sales contact submission email — delivered to the configured sales
 * mailbox (or admin emails fallback). When the prospect left an email the
 * Reply-To header is pinned to it so the operator can respond from any mail
 * client; a callback request may carry a phone number only.
 */
class SalesContactRequestMail extends OpenFormMail implements ShouldQueue
{
    use Queueable;
    use SerializesModels;

    /**
     * @param array<string, mixed> $payload  Validated submission fields.
     * @param array<int, array{name: string, disk: string, path: string, mime: string}> $attachmentsMeta
     * @param array<string, mixed> $meta  IP, UA, referer, submitted_at.
     */
    public function __construct(
        public array $payload,
        public array $attachmentsMeta,
        public array $meta,
    ) {
    }

    public function build(): self
    {
        $appName = config('app.name');
        $isCallback = ($this->payload['request_type'] ?? null) === 'callback';
        $subject = trans($isCallback ? 'messages.sales_contact.callback_mail_subject' : 'messages.sales_contact.mail_subject', [
            'app' => $appName,
            'name' => $this->payload['name'] ?? '',
        ]);

        $mail = $this
            ->markdown('mail.sales.contact-request', [
                'payload' => $this->payload,
                'attachmentsMeta' => $this->attachmentsMeta,
                'meta' => $this->meta,
                'appName' => $appName,
                'isCallback' => $isCallback,
            ])
            ->subject($subject);

        // A callback may arrive with a phone number only.
        if (! empty($this->payload['email'])) {
            $mail->replyTo($this->payload['email'], $this->payload['name'] ?? null);
        }

        foreach ($this->attachmentsMeta as $attachment) {
            $disk = $attachment['disk'] ?? null;
            $path = $attachment['path'] ?? null;
            if (! is_string($disk) || ! is_string($path) || ! Storage::disk($disk)->exists($path)) {
                continue;
            }
            $mail->attachFromStorageDisk(
                $disk,
                $path,
                $attachment['name'] ?? basename($path),
                array_filter(['mime' => $attachment['mime'] ?? null]),
            );
        }

        return $mail;
    }
}
