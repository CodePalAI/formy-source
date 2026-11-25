<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * Internal operations alert: submissions are referencing files that are not in
 * permanent storage. Sent to the deployment's ADMIN_EMAILS, because the last
 * occurrence of this failure was reported to the error tracker for a month
 * without anyone acting on it — mail is the channel that actually gets read.
 *
 * Deliberately not queued: the queue worker is one of the things that can be
 * broken when this fires.
 */
class SubmissionFileIntegrityAlert extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    /**
     * @param  list<array<string, mixed>>  $problems
     */
    public function __construct(
        public string $summary,
        public array $problems,
        public int $checked,
    ) {
    }

    public function build(): self
    {
        return $this
            ->markdown('mail.storage.submission-file-integrity', [
                'summary' => $this->summary,
                'problems' => array_slice($this->problems, 0, 50),
                'total' => count($this->problems),
                'checked' => $this->checked,
                'appName' => config('app.name'),
            ])
            ->subject(sprintf('[%s] Submission files missing from storage', config('app.name')));
    }
}
