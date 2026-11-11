<?php

namespace App\Jobs\Signing;

use App\Mail\Forms\SigningOutcomeMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Privacy\FormPrivacyPolicy;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SignedResponseAmendedException;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Signing\OutcomeRecipients;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * Everyone in a completed signing round gets the signed PDF.
 *
 * Records (or reuses) the authenticated signed artifact, the same bytes the
 * owner downloads and the signature record verifies, then tells every party
 * that the round is complete with that PDF attached. A party the copy would
 * show answers the form keeps from them hears the outcome without it.
 *
 * When the PDF cannot be produced after every retry, the parties still hear
 * how the round ended, with a signed download link that renders on demand.
 * Each round is announced once: retries and a second dispatch find the
 * delivery already done.
 */
final class DeliverSignedCopiesJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 3;

    public function __construct(
        public readonly int $submissionId,
        public readonly int $revision,
    ) {
        // Never ahead of the decision that completed the round.
        $this->afterCommit();
    }

    /**
     * @return list<int>
     */
    public function backoff(): array
    {
        return [30, 120];
    }

    /**
     * Whether a completed round of this response is announced with its
     * signed PDF. Otherwise the parties are told right away, without it.
     *
     * A protected questionnaire (שאלון מוגן) promises that no answer content
     * leaves in mail, so its parties hear the outcome without the PDF.
     */
    public static function isEnabledFor(Form $form, FormSubmission $submission): bool
    {
        return (bool) config('pdf.enabled', false)
            && (($form->signing_flow_settings['send_signed_copy'] ?? true) !== false)
            && ! FormPrivacyPolicy::isProtected($form)
            && SignedPdfArtifact::appliesTo($submission);
    }

    public function handle(SubmissionPdfRenderer $renderer): void
    {
        $submission = $this->currentSubmission();

        if ($submission === null) {
            return;
        }

        // The owner may have switched the copy off since the round completed.
        if (! self::isEnabledFor($submission->form, $submission)) {
            $this->deliver($submission, SigningOutcomeMail::COPY_NONE);

            return;
        }

        try {
            app(SignedPdfArtifact::class)->ensure($submission->form, $submission, $renderer);
        } catch (SignedResponseAmendedException) {
            // Not an outage: the answers were changed after they were signed,
            // so no PDF of them may be presented as signed. The parties still
            // hear that the round is complete.
            Log::info('signing.signed_copies.amended', [
                'submission_id' => $this->submissionId,
                'revision' => $this->revision,
            ]);
            $this->deliver($submission, SigningOutcomeMail::COPY_NONE);

            return;
        }

        $this->deliver($submission, SigningOutcomeMail::COPY_ATTACH);
    }

    /**
     * The render failed for good. The round still ended, and the people in it
     * must hear so: with a link that renders the PDF when it is opened.
     */
    public function failed(?Throwable $exception): void
    {
        Log::warning('signing.signed_copies.render_failed', [
            'submission_id' => $this->submissionId,
            'revision' => $this->revision,
            'error' => $exception?->getMessage(),
        ]);

        $submission = $this->currentSubmission();

        if ($submission === null) {
            return;
        }

        $this->deliver(
            $submission,
            self::isEnabledFor($submission->form, $submission)
                ? SigningOutcomeMail::COPY_LINK
                : SigningOutcomeMail::COPY_NONE,
        );
    }

    /**
     * The response as it stands, when it is still the round that completed.
     * A newer revision has its own round and its own announcement.
     */
    private function currentSubmission(): ?FormSubmission
    {
        $submission = FormSubmission::query()->with('form')->find($this->submissionId);

        if ($submission === null || $submission->form === null) {
            Log::info('signing.signed_copies.submission_gone', [
                'submission_id' => $this->submissionId,
                'revision' => $this->revision,
            ]);

            return null;
        }

        if ((int) $submission->revision !== $this->revision
            || $submission->routing_status !== FormSubmission::ROUTING_COMPLETED) {
            Log::info('signing.signed_copies.round_moved_on', [
                'submission_id' => $this->submissionId,
                'revision' => $this->revision,
                'current_revision' => (int) $submission->revision,
                'routing_status' => $submission->routing_status,
            ]);

            return null;
        }

        return $submission;
    }

    private function deliver(FormSubmission $submission, string $copy): void
    {
        $recipients = OutcomeRecipients::for($submission);

        // Taken only now, after the PDF exists, so a render that failed can
        // be retried; and taken once, so a retry or a second dispatch cannot
        // tell everyone twice.
        if (! Cache::add("signing:signed-copies:{$this->submissionId}:{$this->revision}", true, now()->addDays(2))) {
            Log::info('signing.signed_copies.already_delivered', [
                'submission_id' => $this->submissionId,
                'revision' => $this->revision,
            ]);

            return;
        }

        foreach ($recipients as $recipient) {
            Mail::to($recipient['email'])->queue(new SigningOutcomeMail(
                form: $submission->form,
                submission: $submission,
                outcome: 'completed',
                recipientLocale: $recipient['locale'],
                copy: $recipient['copy'] ? $copy : SigningOutcomeMail::COPY_NONE,
                forOwner: $recipient['owner'],
            ));
        }

        Log::info('signing.outcome.announced', [
            'submission_id' => $this->submissionId,
            'outcome' => 'completed',
            'copy' => $copy,
            'recipients' => count($recipients),
        ]);
    }
}
