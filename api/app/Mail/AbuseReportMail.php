<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;

/**
 * Offensive-content report email — delivered to the configured moderation
 * mailbox (or the admin emails fallback). When the reporter supplies an
 * email, the Reply-To header is pinned to them so the team can follow up.
 */
class AbuseReportMail extends OpenFormMail implements ShouldQueue
{
    use Queueable;
    use SerializesModels;

    /**
     * @param array<string, mixed> $payload  Validated submission fields.
     * @param array<string, mixed> $meta     IP, UA, referer, submitted_at.
     */
    public function __construct(
        public array $payload,
        public array $meta,
    ) {
    }

    public function build(): self
    {
        $appName = config('app.name');
        $subject = trans('messages.abuse_report.mail_subject', [
            'app' => $appName,
            'reason' => $this->payload['reason'] ?? '',
        ]);

        $mail = $this
            ->markdown('mail.abuse.report', [
                'payload' => $this->payload,
                'meta' => $this->meta,
                'appName' => $appName,
            ])
            ->subject($subject);

        $reporterEmail = $this->payload['reporter_email'] ?? null;
        if (is_string($reporterEmail) && trim($reporterEmail) !== '') {
            $mail->replyTo($reporterEmail);
        }

        return $mail;
    }
}
