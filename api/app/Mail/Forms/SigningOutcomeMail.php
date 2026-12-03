<?php

namespace App\Mail\Forms;

use App\Mail\OpenFormMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Signing\OutcomeRecipients;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\URL;
use Throwable;

/**
 * "Everyone has signed" — or "this one is not going ahead".
 *
 * Sent to every party that took part, not only the owner. Someone who signed
 * a document two weeks ago has no way to find out how it ended otherwise, and
 * "did that ever get approved?" is the question this feature exists to stop
 * people having to ask.
 *
 * A completed round can carry the signed PDF itself: attached, or, when it is
 * too large for mail or cannot be read, as a signed download link that
 * expires. Whoever decided the copy may go to this reader chose `$copy`; this
 * only ever falls back from it, never towards sending more.
 */
class SigningOutcomeMail extends OpenFormMail implements ShouldBeEncrypted, ShouldQueue
{
    use Queueable;
    use SerializesModels;

    public const COPY_ATTACH = 'attach';
    public const COPY_LINK = 'link';
    public const COPY_NONE = 'none';

    public function __construct(
        public Form $form,
        public FormSubmission $submission,
        public string $outcome,
        public string $recipientLocale = 'he',
        public ?string $declinedBy = null,
        public ?string $reason = null,
        public string $copy = self::COPY_NONE,
        public bool $forOwner = false,
    ) {
        $this->locale = $recipientLocale;
    }

    public function build()
    {
        $completed = $this->outcome === 'completed';
        // A rendered mail may be built more than once (a preview, then the
        // send), so the fallback lives here rather than in `$this->copy`.
        $copy = $completed ? $this->copy : self::COPY_NONE;
        $tooLarge = false;
        $downloadUrl = null;
        $linkExpiresOn = null;

        if ($copy === self::COPY_ATTACH) {
            $attached = $this->attachSignedCopy();
            if ($attached !== 'attached') {
                $copy = self::COPY_LINK;
                $tooLarge = $attached === 'too_large';
            }
        }

        if ($copy === self::COPY_LINK) {
            [$downloadUrl, $linkExpiresOn] = $this->downloadLink();
            if ($downloadUrl === null) {
                $copy = self::COPY_NONE;
            }
        }

        return $this->markdown('mail.signing.outcome', [
            'form' => $this->form,
            'completed' => $completed,
            'declinedBy' => $this->declinedBy,
            'reason' => $this->reason,
            'copy' => $copy,
            'tooLarge' => $tooLarge,
            'downloadUrl' => $downloadUrl,
            'linkExpiresOn' => $linkExpiresOn,
            'recordPage' => $this->includesRecordPage(),
            'forOwner' => $this->forOwner,
            'dashboardUrl' => $this->forOwner && filled($this->form->slug)
                ? front_url('/forms/'.$this->form->slug.'/show/submissions')
                : null,
            'parties' => $completed ? $this->parties() : [],
        ])->subject(trans(
            $completed
                ? 'messages.mail.subject.signing_completed'
                : 'messages.mail.subject.signing_declined',
            ['form' => $this->form->title],
            $this->locale
        ));
    }

    /**
     * Attach the recorded signed PDF, the exact bytes the signature record
     * verifies. Anything but 'attached' sends a link instead: there may be
     * no recorded copy to read, and a message over the transport's cap is
     * rejected outright, so the reader would get nothing at all.
     *
     * @return 'attached'|'too_large'|'unavailable'
     */
    private function attachSignedCopy(): string
    {
        if (! $this->submission->exists) {
            return 'unavailable';
        }

        try {
            $bytes = SignedPdfArtifact::readCurrentBytes($this->submission);
        } catch (Throwable $e) {
            Log::warning('signing.signed_copies.attachment_unreadable', [
                'submission_id' => $this->submission->id,
                'error' => $e->getMessage(),
            ]);

            return 'unavailable';
        }

        $maxBytes = (int) config('pdf.email_attachment_max_bytes');
        if ($maxBytes > 0 && strlen($bytes) > $maxBytes) {
            Log::info('signing.signed_copies.attachment_too_large', [
                'submission_id' => $this->submission->id,
                'bytes' => strlen($bytes),
                'max_bytes' => $maxBytes,
            ]);

            return 'too_large';
        }

        $this->attachData($bytes, $this->downloadName(), ['mime' => 'application/pdf']);

        return 'attached';
    }

    /**
     * A login-free signed link to the same route the dashboard downloads
     * from, which renders the PDF on demand when no copy is stored yet.
     *
     * @return array{0:?string, 1:?string} the URL and the day it stops working
     */
    private function downloadLink(): array
    {
        $ttl = (int) config('pdf.download_url_ttl_seconds', 60);
        if ($ttl <= 0) {
            $ttl = 60;
        }

        try {
            $expiresAt = now()->addSeconds($ttl);
            $url = URL::temporaryPublicSignedRoute(
                'open.forms.submissions.pdf',
                $expiresAt,
                ['form' => $this->form->id, 'submission' => $this->submission->id]
            );
        } catch (Throwable $e) {
            Log::warning('signing.signed_copies.link_unavailable', [
                'submission_id' => $this->submission->id,
                'error' => $e->getMessage(),
            ]);

            return [null, null];
        }

        return [
            $url,
            $expiresAt->copy()
                ->setTimezone((string) config('email.send_window.timezone', 'Asia/Jerusalem'))
                ->locale($this->locale)
                ->isoFormat('LL'),
        ];
    }

    private function downloadName(): string
    {
        return sprintf(
            '%s-%s-%d.pdf',
            $this->form->slug ?: 'form',
            trans('messages.form_submission.pdf_filename_suffix'),
            $this->submission->id,
        );
    }

    /**
     * Whether the PDF ends with the signature record page. It is rendered
     * from the form as this round froze it, so that copy's setting decides.
     */
    private function includesRecordPage(): bool
    {
        $snapshot = OutcomeRecipients::formSnapshot($this->submission);
        $settings = array_key_exists('pdf_settings', $snapshot)
            ? (array) ($snapshot['pdf_settings'] ?? [])
            : (array) ($this->form->pdf_settings ?? []);

        return ! empty($settings['include_signature_certificate']);
    }

    /**
     * Who signed or approved this round, in the order they were asked.
     *
     * @return list<array{name:string, date:?string}>
     */
    private function parties(): array
    {
        if (! $this->submission->exists) {
            return [];
        }

        $timezone = (string) config('email.send_window.timezone', 'Asia/Jerusalem');

        return $this->submission->participants()
            ->where('revision', $this->submission->revision)
            ->whereNotNull('decision')
            ->orderBy('routing_order')
            ->orderBy('id')
            ->get()
            ->values()
            ->map(fn ($participant, int $index) => [
                'name' => (string) ($participant->name ?: $participant->label ?: trans(
                    'messages.mail.signing_outcome.party_fallback',
                    ['position' => $index + 1],
                )),
                'date' => $participant->completed_at
                    ?->copy()
                    ->setTimezone($timezone)
                    ->locale($this->locale)
                    ->isoFormat('LLL'),
            ])
            ->all();
    }
}
