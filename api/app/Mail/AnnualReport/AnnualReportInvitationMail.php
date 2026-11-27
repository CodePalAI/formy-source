<?php

namespace App\Mail\AnnualReport;

use App\Mail\OpenFormMail;
use App\Models\AnnualReport\AnnualReportRequest;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;

/**
 * "Your annual report is waiting for your signature" — the link, and how the
 * page will ask the client to identify themselves. Never the code, the file
 * name or anything from the report: the link alone opens nothing.
 *
 * Sent from Formy's own domain naming the representative, with the
 * representative as Reply-To, for the same deliverability reason as
 * SigningInvitationMail.
 */
class AnnualReportInvitationMail extends OpenFormMail implements ShouldBeEncrypted, ShouldQueue
{
    use SerializesModels;

    public function __construct(
        public AnnualReportRequest $request,
        public string $signingUrl,
        public string $senderName,
        public string $officeName,
    ) {
        $this->locale = 'he';
    }

    public function build()
    {
        $method = $this->request->identity_method;
        $mail = $this->markdown('mail.annual-report.invitation', [
            'clientName' => $this->request->client_name,
            'senderName' => $this->senderName,
            'officeName' => $this->officeName,
            'taxYear' => $this->request->tax_year,
            'how' => match ($method) {
                AnnualReportRequest::METHOD_PASSCODE => 'how_passcode',
                AnnualReportRequest::METHOD_BOTH => 'how_both',
                default => 'how_otp',
            },
            'hint' => (string) ($this->request->passcode_hint ?? ''),
            'signingUrl' => $this->signingUrl,
            'expiresAt' => $this->request->expires_at,
        ])->subject(trans('annual_report.mail.subject.invitation', ['sender' => $this->senderName]));

        $replyTo = $this->request->sender()['email'] ?? null;
        if (is_string($replyTo) && $replyTo !== '') {
            $mail->replyTo($replyTo, $this->senderName);
        }

        return $mail;
    }
}
