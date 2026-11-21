<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;

/**
 * "Please add this integration" email — delivered to the configured
 * integration-requests mailbox (or the admin emails fallback). Reply-To is
 * pinned to the requester so the team can answer straight from the inbox.
 */
class IntegrationRequestMail extends OpenFormMail implements ShouldQueue
{
    use Queueable;
    use SerializesModels;

    /**
     * @param array<string, mixed> $payload   Validated submission fields.
     * @param array<string, mixed> $requester Name, email, id, workspace.
     * @param array<string, mixed> $meta      IP, UA, referer, submitted_at.
     */
    public function __construct(
        public array $payload,
        public array $requester,
        public array $meta,
    ) {
    }

    public function build(): self
    {
        $appName = config('app.name');

        $mail = $this
            ->markdown('mail.integrations.request', [
                'payload' => $this->payload,
                'requester' => $this->requester,
                'meta' => $this->meta,
                'appName' => $appName,
            ])
            ->subject(trans('messages.integration_request.mail_subject', [
                'app' => $appName,
                'tool' => $this->payload['tool'] ?? '',
            ]));

        $requesterEmail = $this->requester['email'] ?? null;
        if (is_string($requesterEmail) && trim($requesterEmail) !== '') {
            $mail->replyTo($requesterEmail, $this->requester['name'] ?? null);
        }

        return $mail;
    }
}
