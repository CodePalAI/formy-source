<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;

/**
 * "Please connect Morning for us" request, delivered to the support mailbox.
 *
 * Raised from the Morning integration editor by a user who has no usable
 * connection. Reply-To is pinned to the requester so support can answer from
 * any mail client without first looking the account up.
 */
class MorningSetupRequestMail extends OpenFormMail implements ShouldQueue
{
    use Queueable;
    use SerializesModels;

    /**
     * @param array<string, mixed> $requester  Name, email and id of the caller.
     * @param array<string, mixed> $workspace  Id, name and plan of the workspace.
     * @param array<string, mixed> $context    Form and request metadata.
     */
    public function __construct(
        public array $requester,
        public array $workspace,
        public array $context,
    ) {
    }

    public function build(): self
    {
        $subject = trans('messages.morning.setup_request.mail_subject', [
            'workspace' => $this->workspace['name'] ?? '',
        ]);

        $mail = $this
            ->markdown('mail.morning.setup-request', [
                'requester' => $this->requester,
                'workspace' => $this->workspace,
                'context' => $this->context,
                'appName' => config('app.name'),
            ])
            ->subject($subject);

        if (! empty($this->requester['email'])) {
            $mail->replyTo($this->requester['email'], $this->requester['name'] ?? null);
        }

        return $mail;
    }
}
