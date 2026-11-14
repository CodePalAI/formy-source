<?php

namespace App\Mail\AnnualReport;

use App\Mail\OpenFormMail;
use App\Models\AnnualReport\AnnualReportRequest;
use Illuminate\Queue\SerializesModels;

/**
 * The signed report, with its signing-path certificate, to the signer (2.4.2)
 * or back to the representative (2.4.3). Sent from DeliverAnnualReportCopiesJob,
 * which is itself queued and records each copy once, so this is not queued.
 *
 * The PDF is attached when it fits a mail provider's message limit; above it
 * the signer is pointed back at their link (a code is needed to download) and
 * the representative at the request in Formy.
 */
class AnnualReportSignedCopyMail extends OpenFormMail
{
    use SerializesModels;

    public const AUDIENCE_SIGNER = 'signer';
    public const AUDIENCE_REPRESENTATIVE = 'representative';

    public function __construct(
        public AnnualReportRequest $request,
        public string $audience,
        public string $pdfSha256,
        public ?string $pdfBytes,
        public string $fileName,
        public string $recipientName,
        public ?string $requestUrl = null,
    ) {
        $this->locale = 'he';
    }

    public function build()
    {
        $signer = $this->audience === self::AUDIENCE_SIGNER;
        $form = $this->request->form;
        $mail = $this->markdown('mail.annual-report.signed-copy', [
            'signer' => $signer,
            'recipientName' => $this->recipientName,
            'clientName' => $this->request->client_name,
            'formTitle' => (string) ($form?->title ?? ''),
            'attached' => $this->pdfBytes !== null,
            'pdfSha256' => $this->pdfSha256,
            'requestUrl' => $this->requestUrl,
        ])->subject($signer
            ? trans('annual_report.mail.subject.signed_copy_signer')
            : trans('annual_report.mail.subject.signed_copy_representative', ['client' => $this->request->client_name]));

        if ($this->pdfBytes !== null) {
            $mail->attachData($this->pdfBytes, $this->fileName, ['mime' => 'application/pdf']);
        }

        $sender = $this->request->sender();
        if ($signer && is_string($replyTo = $sender['email'] ?? null) && $replyTo !== '') {
            $mail->replyTo($replyTo, (string) (($sender['name'] ?? '') ?: $replyTo));
        }

        return $mail;
    }
}
